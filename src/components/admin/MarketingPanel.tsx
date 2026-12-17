import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Loader2, Plus, Search, Trash2 } from "lucide-react";
import { CAMPAIGN_CHANNELS, CAMPAIGN_STATUSES } from "../../../shared/marketing";

async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
function Section({ title, children }: { title: string; children: ReactNode }) { return <section className={card}><h2 className="mb-3 text-sm font-extrabold text-slate-900">{title}</h2>{children}</section>; }
function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="min-h-[88px] rounded-2xl border border-white/70 bg-white/80 p-4 shadow-sm"><div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</div><div className="mt-1 text-2xl font-extrabold text-slate-900">{value}</div>{sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}</div>;
}
const Fail = ({ e, retry }: { e: unknown; retry: () => void }) => <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm font-medium text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(e as Error)?.message || "Could not load."}</span><button onClick={retry} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;

interface Row { id: string; name: string; channel: string; status: string; spend: number; sourceTag: string; leads: number; customers: number; revenue: number; costPerLead: number | null; roiPercent: number | null; tracked: boolean }
interface CampaignReport { campaigns: Row[]; totals: { spend: number; leads: number; revenue: number; roiPercent: number | null }; untracked: number }
interface Group { key: string; label: string; leads: number; customers: number; revenue: number; conversionPercent: number }
interface Analytics { conversion: { leads: number; customers: number; conversionPercent: number; bySource: Group[]; byService: Group[] }; revenue: { totalRevenue: number; outstanding: number; averageProjectValue: number | null; monthly: { month: string; revenue: number }[]; byService: { service: string; revenue: number }[] } }

/** Marketing: campaigns with real spend vs the leads/revenue that carry the campaign's source tag, plus conversion and revenue analytics. */
export function MarketingPanel() {
  const qc = useQueryClient();
  const rep = useQuery({ queryKey: ["os", "campaigns"], queryFn: () => call<CampaignReport>("os-campaigns") });
  const an = useQuery({ queryKey: ["os", "analytics"], queryFn: () => call<Analytics>("os-analytics") });
  const [f, setF] = useState({ name: "", channel: "instagram", status: "running", spend: "", sourceTag: "" });
  const refresh = () => qc.invalidateQueries({ queryKey: ["os"] });
  const add = useMutation({ mutationFn: () => call("os-campaign", { op: "create", ...f, spend: Number(f.spend || 0) }), onSuccess: () => { toast.success("Campaign added"); setF({ ...f, name: "", spend: "", sourceTag: "" }); refresh(); }, onError: (e: Error) => toast.error(e.message) });
  const patch = useMutation({ mutationFn: (b: Record<string, unknown>) => call("os-campaign", { op: "update", ...b }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });
  const del = useMutation({ mutationFn: (id: string) => call("os-campaign", { op: "delete", id }), onSuccess: () => { toast.success("Campaign deleted"); refresh(); }, onError: (e: Error) => toast.error(e.message) });

  if (rep.isLoading || an.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (rep.isError || an.isError || !rep.data || !an.data) return <Fail e={rep.error || an.error} retry={() => { rep.refetch(); an.refetch(); }} />;
  const r = rep.data, a = an.data, maxM = Math.max(1, ...a.revenue.monthly.map((m) => m.revenue));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Conversion" value={`${a.conversion.conversionPercent}%`} sub={`${a.conversion.customers} of ${a.conversion.leads} leads paid`} />
        <Tile label="Total revenue" value={inr(a.revenue.totalRevenue)} sub={a.revenue.averageProjectValue == null ? undefined : `avg project ${inr(a.revenue.averageProjectValue)}`} />
        <Tile label="Campaign spend" value={inr(r.totals.spend)} sub={`${r.totals.leads} attributed leads`} />
        <Tile label="Campaign ROI" value={r.totals.roiPercent == null ? "—" : `${r.totals.roiPercent}%`} sub="attributed revenue vs spend" />
      </div>

      <Section title="Campaigns">
        {r.campaigns.length === 0 ? <p className="text-sm text-slate-500">No campaigns yet. Add one below — spend is what you entered, leads are matched by the source tag.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
            <thead className="text-[11px] uppercase tracking-wider text-slate-500"><tr><th className="py-2">Campaign</th><th>Status</th><th className="text-right">Spend</th><th className="text-right">Leads</th><th className="text-right">Revenue</th><th className="text-right">CPL</th><th className="text-right">ROI</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {r.campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-2"><div className="font-semibold text-slate-800">{c.name}</div><div className="text-xs text-slate-500">{c.channel}{c.tracked ? ` · tag “${c.sourceTag}”` : " · no source tag (not tracked)"}</div></td>
                  <td><select aria-label="Status" className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs" value={c.status} onChange={(e) => patch.mutate({ id: c.id, status: e.target.value })}>{CAMPAIGN_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></td>
                  <td className="text-right">{inr(c.spend)}</td><td className="text-right">{c.leads}</td><td className="text-right">{inr(c.revenue)}</td>
                  <td className="text-right">{c.costPerLead == null ? "—" : inr(c.costPerLead)}</td>
                  <td className={`text-right font-bold ${c.roiPercent != null && c.roiPercent < 0 ? "text-rose-600" : "text-emerald-600"}`}>{c.roiPercent == null ? "—" : `${c.roiPercent}%`}</td>
                  <td className="text-right"><button aria-label="Delete campaign" onClick={() => { if (window.confirm(`Delete “${c.name}”?`)) del.mutate(c.id); }} className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-6">
          <input className={`${input} col-span-2`} placeholder="Campaign name" aria-label="Campaign name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <select className={input} aria-label="Channel" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{CAMPAIGN_CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
          <input className={input} inputMode="numeric" placeholder="Spend ₹" aria-label="Spend" value={f.spend} onChange={(e) => setF({ ...f, spend: e.target.value.replace(/\D/g, "") })} />
          <input className={input} placeholder="Source tag" aria-label="Source tag" value={f.sourceTag} onChange={(e) => setF({ ...f, sourceTag: e.target.value })} />
          <button disabled={add.isPending} className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60"><Plus className="h-4 w-4" />Add</button>
        </form>
        <p className="mt-2 text-xs text-slate-500">Source tag = the text that appears in a lead’s source (e.g. the utm_campaign in your ad link). Without it, no leads are attributed.{r.untracked > 0 ? ` ${r.untracked} campaign(s) have no tag.` : ""}</p>
      </Section>

      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Where leads come from">
          {a.conversion.bySource.length === 0 ? <p className="text-sm text-slate-500">No leads yet.</p> : (
            <ul className="divide-y divide-slate-100 text-sm">{a.conversion.bySource.map((s) => <li key={s.key} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate font-semibold text-slate-800">{s.label}</span><span className="shrink-0 text-xs text-slate-500">{s.leads} leads · {s.customers} paid · {s.conversionPercent}% · <b className="text-slate-800">{inr(s.revenue)}</b></span></li>)}</ul>
          )}
        </Section>
        <Section title="Revenue by month">
          {a.revenue.monthly.length === 0 ? <p className="text-sm text-slate-500">No payments recorded yet.</p> : (
            <ul className="space-y-2">{a.revenue.monthly.map((m) => <li key={m.month}><div className="flex justify-between text-xs font-semibold text-slate-600"><span>{m.month}</span><span>{inr(m.revenue)}</span></div><div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-primary" style={{ width: `${(m.revenue / maxM) * 100}%` }} /></div></li>)}</ul>
          )}
          {a.revenue.byService.length > 0 && <div className="mt-4 flex flex-wrap gap-2">{a.revenue.byService.map((s) => <span key={s.service} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">{s.service} {inr(s.revenue)}</span>)}</div>}
        </Section>
      </div>
    </div>
  );
}

interface Entry { id: string; title: string; body: string; tags: string[]; updatedAt: string }
/** Knowledge base: notes the owner wants the AI (and himself) to be able to look up — pricing rules, scripts, preferences. */
export function KnowledgePanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["os", "kb"], queryFn: () => call<{ entries: Entry[] }>("os-kb") });
  const [f, setF] = useState({ id: "", title: "", body: "", tags: "" });
  const [find, setFind] = useState("");
  const save = useMutation({ mutationFn: () => call("os-kbnote", { op: "save", ...f }), onSuccess: () => { toast.success("Saved"); setF({ id: "", title: "", body: "", tags: "" }); qc.invalidateQueries({ queryKey: ["os"] }); }, onError: (e: Error) => toast.error(e.message) });
  const del = useMutation({ mutationFn: (id: string) => call("os-kbnote", { op: "delete", id }), onSuccess: () => { toast.success("Deleted"); qc.invalidateQueries({ queryKey: ["os"] }); }, onError: (e: Error) => toast.error(e.message) });
  if (q.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (q.isError || !q.data) return <Fail e={q.error} retry={() => q.refetch()} />;
  const w = find.trim().toLowerCase();
  const list = q.data.entries.filter((e) => !w || `${e.title} ${e.body} ${e.tags.join(" ")}`.toLowerCase().includes(w));
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <Section title={f.id ? "Edit note" : "Add a note"}>
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-3">
          <input className={input} placeholder="Title (e.g. Website pricing rule)" aria-label="Title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <textarea className={`${input} min-h-[140px]`} placeholder="What should be remembered?" aria-label="Note" value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
          <input className={input} placeholder="Tags, comma separated" aria-label="Tags" value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} />
          <div className="flex gap-2"><button disabled={save.isPending} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">{f.id ? "Save changes" : "Add note"}</button>{f.id && <button type="button" onClick={() => setF({ id: "", title: "", body: "", tags: "" })} className="rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-600">Cancel</button>}</div>
        </form>
        <p className="mt-3 text-xs text-slate-500">Your AI can search these notes through the connector and will only answer from what is written here.</p>
      </Section>
      <Section title={`Notes (${q.data.entries.length})`}>
        <div className="relative mb-3"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input className={`${input} pl-9`} placeholder="Search notes" aria-label="Search notes" value={find} onChange={(e) => setFind(e.target.value)} /></div>
        {list.length === 0 ? <p className="text-sm text-slate-500">{q.data.entries.length ? "Nothing matches." : "No notes yet."}</p> : (
          <ul className="max-h-[520px] space-y-2 overflow-y-auto">
            {list.map((e) => (
              <li key={e.id} className="rounded-2xl bg-white/80 p-3 shadow-sm">
                <div className="flex items-start gap-2"><button className="min-w-0 flex-1 text-left" onClick={() => setF({ id: e.id, title: e.title, body: e.body, tags: e.tags.join(", ") })}><div className="font-semibold text-slate-800">{e.title}</div><div className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-slate-600">{e.body}</div>{e.tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{e.tags.map((t) => <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{t}</span>)}</div>}</button>
                  <button aria-label="Delete note" onClick={() => { if (window.confirm("Delete this note?")) del.mutate(e.id); }} className="rounded-full p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button></div>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
