import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Download, Loader2, LogOut, RefreshCw, Trash2 } from "lucide-react";
import { DATA_SECTIONS } from "../../../shared/intel";

/**
 * "Intelligence" tab: visitor analytics, live monitor, visitor profiles, leads and privacy requests.
 * Every number comes from /api/admin/intel-* behind the admin session. Three kinds of information are always shown apart:
 * what was OBSERVED, what the visitor PROVIDED, and what the system ESTIMATED (a behavioural guess, never a fact).
 */
type Json = Record<string, any>;
const card = "rounded-3xl border border-white/60 bg-white/70 p-4 shadow-xl backdrop-blur-xl sm:p-5";
const pill = "rounded-full px-4 py-1.5 text-xs font-bold transition-colors";
const IST: Intl.DateTimeFormatOptions = { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true };
const when = (t?: number) => (t ? new Date(t).toLocaleString("en-IN", IST) : "—");
const dur = (s = 0) => (s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const ago = (t?: number) => { if (!t) return "—"; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`; };
const place = (o: Json) => [o.city, o.region, o.country].filter(Boolean).join(", ") || "Unknown";

async function call<T = Json>(action: string, o: { query?: Record<string, string>; body?: unknown } = {}): Promise<T> {
  const qs = o.query ? `?${new URLSearchParams(o.query)}` : "";
  const res = await fetch(`/api/admin/${action}${qs}`, {
    method: o.body !== undefined ? "POST" : "GET", credentials: "same-origin",
    ...(o.body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(o.body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Request failed"), { status: res.status });
  return data as T;
}

function State({ q, empty, children }: { q: { isLoading: boolean; error: unknown; refetch: () => void }; empty?: boolean; children: ReactNode }) {
  if (q.isLoading) return <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading" /></div>;
  if (q.error) return (
    <div role="alert" className={`${card} flex items-start gap-3 text-sm text-slate-700`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <div><p className="font-semibold">{(q.error as Error).message}</p><button type="button" onClick={() => q.refetch()} className="mt-1 font-bold text-primary underline">Try again</button></div>
    </div>
  );
  if (empty) return <div className={`${card} text-center text-sm text-slate-500`}>Nothing here yet. Data appears after visitors opt in to analytics.</div>;
  return <>{children}</>;
}

const Stat = ({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) => (
  <div className={card}><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p><p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{value}</p>{hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}</div>
);
function Bars({ title, rows, fmt }: { title: string; rows: { key: string; count: number }[]; fmt?: (k: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={card}>
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      <ul className="mt-3 space-y-2.5">
        {rows.length === 0 && <li className="text-sm text-slate-400">No data in this period</li>}
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex justify-between gap-3 text-sm"><span className="truncate font-medium text-slate-800">{fmt ? fmt(r.key) : r.key}</span><span className="shrink-0 tabular-nums text-slate-500">{r.count}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (r.count / max) * 100)}%` }} /></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
function Trend({ series }: { series: { day: string; visits: number; pageViews: number }[] }) {
  const max = Math.max(1, ...series.map((s) => s.visits));
  return (
    <section className={card} aria-label="Visits per day">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Visits per day</h3>
      <div className="mt-3 flex h-28 items-end gap-[3px]" role="img" aria-label={`Daily visits, highest ${max}`}>
        {series.map((s) => <div key={s.day} title={`${s.day}: ${s.visits} visits, ${s.pageViews} page views`} className="min-w-[3px] flex-1 rounded-t bg-primary/80" style={{ height: `${Math.max(3, (s.visits / max) * 100)}%` }} />)}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-400"><span>{series[0]?.day}</span><span>{series.at(-1)?.day}</span></div>
    </section>
  );
}

/* ───────────── Overview ───────────── */
function Overview() {
  const [range, setRange] = useState("7d");
  const today = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState(today), [to, setTo] = useState(today);
  const [applied, setApplied] = useState({ from: today, to: today });
  const query = range === "custom" ? { range, from: applied.from, to: applied.to } : { range };
  const q = useQuery({ queryKey: ["admin", "intel", "summary", query], queryFn: () => call("intel-summary", { query }), retry: false, refetchInterval: 60_000 });
  const s = q.data as Json | undefined;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {[["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["custom", "Custom"]].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={range === k} onClick={() => setRange(k)} className={`${pill} ${range === k ? "bg-primary text-white" : "border border-slate-200 bg-white/80 text-slate-600"}`}>{l}</button>
        ))}
        {range === "custom" && (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); setApplied({ from, to }); }}>
            <input aria-label="From date" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs" />
            <input aria-label="To date" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs" />
            <button className={`${pill} bg-primary text-white`}>Apply</button>
          </form>
        )}
        <button type="button" onClick={() => q.refetch()} aria-label="Refresh" className="ml-auto rounded-full border border-slate-200 bg-white/80 p-2 text-slate-600"><RefreshCw className={`h-4 w-4 ${q.isFetching ? "animate-spin" : ""}`} /></button>
      </div>
      <State q={q} empty={!!s && s.totals.visits === 0}>
        {s && (<>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Live now" value={s.totals.live} hint="active in last 5 min" />
            <Stat label="Visits" value={s.totals.visits} hint={`${s.totals.pageViews} page views`} />
            <Stat label="Unique visitors" value={s.totals.uniqueVisitors} hint={`${s.totals.returningVisitorSessions} visits from returning visitors`} />
            <Stat label="Avg. active time" value={dur(s.totals.avgSessionSeconds)} hint="per visit" />
            <Stat label="Conversion rate" value={`${s.totals.conversionRatePct}%`} hint={`${s.totals.convertedSessions} visits with an enquiry`} />
            <Stat label="Enquiries" value={s.totals.enquiries} hint={`${s.totals.enquiriesPer100Visitors} per 100 visitors`} />
          </div>
          <Trend series={s.series} />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Bars title="Most popular services" rows={s.services} />
            <Bars title="Most viewed projects" rows={s.projects} />
            <Bars title="Most visited pages" rows={s.pages} />
            <Bars title="Traffic sources" rows={s.sources} />
            <Bars title="Devices" rows={s.devices} />
            <Bars title="Countries" rows={s.countries} />
            <Bars title="States (opted-in visitors)" rows={s.regions} />
            <Bars title="Cities (opted-in visitors)" rows={s.cities} />
            <Bars title="Interest mix (actions per category)" rows={s.interestMix.map((m: Json) => ({ key: m.label, count: m.actions }))} />
          </div>
          <section className={`${card} overflow-x-auto`}>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">Top landing pages</h3>
            <table className="mt-3 w-full min-w-[420px] text-left text-sm">
              <thead className="text-xs text-slate-500"><tr><th className="py-1">Page</th><th>Visits</th><th>Enquiries</th><th>Conversion</th></tr></thead>
              <tbody>{s.landing.map((l: Json) => <tr key={l.page} className="border-t border-slate-100"><td className="py-1.5 font-medium">{l.page}</td><td>{l.visits}</td><td>{l.enquiries}</td><td>{l.conversionPct}%</td></tr>)}
                {s.landing.length === 0 && <tr><td colSpan={4} className="py-2 text-slate-400">No data in this period</td></tr>}</tbody>
            </table>
          </section>
          <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">{s.notes.map((n: string) => <li key={n}>{n}</li>)}</ul>
        </>)}
      </State>
    </div>
  );
}

/* ───────────── Live ───────────── */
function Live({ open }: { open: (vid: string) => void }) {
  const q = useQuery({ queryKey: ["admin", "intel", "live"], queryFn: () => call("intel-live"), retry: false, refetchInterval: 15_000 });
  const rows: Json[] = q.data?.live ?? [];
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Visitors with activity in the last 5 minutes (refreshes every 15 s). Visitors who closed the tab or went idle drop off automatically.</p>
      <State q={q} empty={!q.isLoading && !q.error && rows.length === 0}>
        <div className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <button key={r.sid} type="button" onClick={() => open(r.vid)} className={`${card} text-left transition-shadow hover:shadow-2xl`}>
              <div className="flex items-center justify-between"><span className="font-bold text-slate-900">Visitor #{r.number ?? "?"}</span><span className="text-xs text-emerald-600">● {ago(r.lastActivity)}</span></div>
              <p className="mt-1 text-sm text-slate-700">{r.page ?? "—"}</p>
              <p className="mt-1 text-xs text-slate-500">{[r.device, r.os, r.browser].filter(Boolean).join(" · ")} · {place(r)} · via {r.source ?? "Direct"}</p>
              <p className="mt-1 text-xs text-slate-500">On site {dur(r.activeSeconds)}</p>
            </button>
          ))}
        </div>
      </State>
    </div>
  );
}

/* ───────────── Visitors + profile ───────────── */
function Visitors({ open }: { open: (vid: string) => void }) {
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ["admin", "intel", "visitors", offset], queryFn: () => call("intel-visitors", { query: { limit: "25", offset: String(offset) } }), retry: false });
  const rows: Json[] = q.data?.visitors ?? [];
  return (
    <State q={q} empty={!q.isLoading && !q.error && rows.length === 0}>
      <div className="space-y-2">
        {rows.map((v) => (
          <button key={v.vid} type="button" onClick={() => open(v.vid)} className={`${card} flex w-full items-center justify-between gap-3 text-left`}>
            <div className="min-w-0"><p className="font-bold text-slate-900">Visitor #{v.number ?? "?"} {v.returning && <span className="ml-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] text-sky-700">returning</span>}</p>
              <p className="truncate text-xs text-slate-500">{[v.device, v.os, v.browser].filter(Boolean).join(" · ") || "—"} · {place(v)} · {v.firstSource ?? "Direct"}</p></div>
            <div className="shrink-0 text-right text-xs text-slate-500"><p>{v.sessions ?? 0} visits</p><p>{when(v.lastSeen)}</p></div>
          </button>
        ))}
        <div className="flex justify-between pt-1">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 25))} className={`${pill} border border-slate-200 bg-white/80 disabled:opacity-40`}>Newer</button>
          <button type="button" disabled={offset + 25 >= (q.data?.total ?? 0)} onClick={() => setOffset(offset + 25)} className={`${pill} border border-slate-200 bg-white/80 disabled:opacity-40`}>Older</button>
        </div>
      </div>
    </State>
  );
}

const Section = ({ tone, title, note, children }: { tone: "obs" | "vol" | "est"; title: string; note?: string; children: ReactNode }) => (
  <section className={`${card} ${tone === "est" ? "border-amber-200 bg-amber-50/60" : tone === "vol" ? "border-sky-200" : ""}`}>
    <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
    {note && <p className="mt-0.5 text-xs text-slate-500">{note}</p>}
    <div className="mt-3">{children}</div>
  </section>
);
const KV = ({ k, v }: { k: string; v: ReactNode }) => <div className="flex justify-between gap-3 border-t border-slate-100 py-1.5 text-sm first:border-0"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-800">{v ?? "—"}</dd></div>;
const levelCls = (l: string) => (l === "High" ? "bg-emerald-100 text-emerald-700" : l === "Medium" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600");

function Profile({ vid, back, onLogout }: { vid: string; back: () => void; onLogout: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "intel", "visitor", vid], queryFn: () => call("intel-visitor", { query: { vid } }), retry: false });
  const [notes, setNotes] = useState<string | null>(null), [follow, setFollow] = useState<string | null>(null);
  const save = useMutation({ mutationFn: (b: Json) => call("intel-lead-update", { body: { vid, ...b } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "intel"] }) });
  const erase = useMutation({ mutationFn: () => call("intel-erase", { body: { vid } }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "intel"] }); back(); } });
  if ((q.error as any)?.status === 401) onLogout();
  const r = q.data as Json | undefined;
  return (
    <div className="space-y-3">
      <button type="button" onClick={back} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><ArrowLeft className="h-4 w-4" /> Back</button>
      <State q={q}>
        {r && (<>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-extrabold text-slate-900">Visitor #{r.number ?? "?"}</h2>
            <button type="button" onClick={() => { if (window.confirm("Permanently erase everything stored about this visitor? This cannot be undone.")) erase.mutate(); }} className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-white/80 px-3 py-1.5 text-xs font-bold text-red-600"><Trash2 className="h-3.5 w-3.5" /> Erase visitor</button>
          </div>
          <p className="text-xs text-slate-500">Consent on record: analytics {r.consent.current?.a ? "yes" : "no"} · personalization {r.consent.current?.p ? "yes" : "no"} · location {r.consent.current?.l ? "yes" : "no"} (since {when(r.consent.current?.t)})</p>

          <Section tone="obs" title={DATA_SECTIONS.observed} note="Measured by the site. No IP address or browser string is stored.">
            {r.observed.firstSeen ? (<>
              <dl>
                <KV k="Device" v={[r.observed.device, r.observed.os, r.observed.browser].filter(Boolean).join(" · ")} />
                <KV k="Screen / language / timezone" v={[r.observed.screen, r.observed.language, r.observed.timezone].filter(Boolean).join(" · ")} />
                <KV k="Approximate location" v={place(r.observed)} />
                <KV k="First seen" v={when(r.observed.firstSeen)} /><KV k="Last seen" v={when(r.observed.lastSeen)} />
                <KV k="Visits" v={`${r.observed.sessions} (${r.observed.returning ? "returning visitor" : "first visit"})`} />
                <KV k="First landing / source" v={`${r.observed.firstLanding ?? "—"} · ${r.observed.firstSource ?? "—"}`} />
                {Object.keys(r.observed.firstUtm ?? {}).length > 0 && <KV k="Campaign (UTM)" v={Object.entries(r.observed.firstUtm).map(([k, v]) => `${k}=${v}`).join(", ")} />}
              </dl>
              <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">Visits</h4>
              <ul className="mt-1 space-y-1 text-sm">{r.observed.sessionList.map((s: Json) => <li key={s.sid} className="rounded-xl bg-white/60 px-3 py-2"><span className="font-medium">{when(s.start)}</span> · {dur(s.activeSeconds)} · {s.pageViews} pages · in {s.landing} via {s.source} · left on {s.exitPage ?? "—"}</li>)}</ul>
              <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">Activity (newest first)</h4>
              <ol className="mt-1 max-h-72 space-y-1 overflow-y-auto text-sm">{r.observed.events.map((e: Json) => <li key={e.i} className="flex justify-between gap-3 rounded-xl bg-white/60 px-3 py-1.5"><span><b>{e.n.replace(/_/g, " ")}</b>{e.k ? ` · ${e.k}` : ""}{e.v ? ` · ${e.v}%` : ""} <span className="text-slate-400">{e.p}</span></span><span className="shrink-0 text-xs text-slate-400">{when(e.t)}</span></li>)}</ol>
            </>) : <p className="text-sm text-slate-500">No analytics recorded for this visitor (analytics not allowed or withdrawn).</p>}
          </Section>

          <Section tone="vol" title={DATA_SECTIONS.voluntary} note="Typed in by the visitor themself. Shown as what they said — not verified.">
            {r.voluntary ? <dl>
              <KV k="They describe themselves as" v={r.voluntary.role?.replace(/_/g, " ")} /><KV k="Services they selected" v={r.voluntary.services?.join(", ")} />
              <KV k="Planning to build" v={r.voluntary.build?.replace(/_/g, " ")} /><KV k="Budget they chose" v={r.voluntary.budget?.replace(/_/g, " ")} /><KV k="When they said they'd start" v={r.voluntary.start?.replace(/_/g, " ")} />
              <KV k="Name" v={r.voluntary.name} /><KV k="Email" v={r.voluntary.email} /><KV k="WhatsApp" v={r.voluntary.whatsapp} />
            </dl> : <p className="text-sm text-slate-500">The visitor has not shared anything.</p>}
          </Section>

          <Section tone="est" title={DATA_SECTIONS.estimates} note={r.estimates.basis}>
            <p className="text-sm"><b>Likely intent: {r.estimates.intent.primary.label}</b> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${levelCls(r.estimates.intent.primary.level)}`}>{r.estimates.intent.primary.level} confidence ({Math.round(r.estimates.intent.primary.confidence * 100)}%)</span></p>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">{r.estimates.intent.primary.signals.map((s: Json) => <li key={s.text}>{s.text} {s.source === "voluntary" && <i>(their own answer)</i>}</li>)}</ul>
            {r.estimates.intent.others.length > 0 && <p className="mt-2 text-xs text-slate-600">Also possible: {r.estimates.intent.others.map((o: Json) => `${o.label} (${o.level})`).join(" · ")}</p>}
            <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">Interest by category (score from activity)</h4>
            <ul className="mt-1 space-y-2">{r.estimates.interests.filter((i: Json) => i.score > 0).map((i: Json) => (
              <li key={i.category}><details><summary className="flex cursor-pointer justify-between text-sm"><span className="font-medium">{i.label}</span><span><b>{i.score}</b> <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${levelCls(i.level)}`}>{i.level}</span></span></summary>
                <ul className="ml-4 mt-1 list-disc text-xs text-slate-600">{i.contributions.map((c: Json, n: number) => <li key={n}>+{c.points} {c.label}{c.target ? ` (${c.target})` : ""}{c.inferredFrom ? ` — assumed from the ${c.inferredFrom}` : ""} · {when(c.at)}</li>)}</ul></details></li>))}
              {r.estimates.interests.every((i: Json) => i.score === 0) && <li className="text-sm text-slate-500">No interest signals yet.</li>}</ul>
            {r.estimates.truncated && <p className="mt-2 text-xs text-amber-700">Only the most recent 300 actions are reflected.</p>}
          </Section>

          <Section tone="est" title="Lead" note="Internal sales estimate. Nothing is ever sent to the visitor automatically.">
            <p className="text-sm"><b>{r.lead.category}</b> · stage {r.lead.stage} · score <b>{r.lead.score}</b></p>
            <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">{r.lead.parts.map((p: Json) => <li key={p.label}>+{p.points} {p.label} {p.source === "voluntary" && <i>(their own answer)</i>}</li>)}</ul>
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
              <p className="text-xs text-amber-700">Notes are personal data: they appear if the visitor asks to see their data, and are deleted if they withdraw consent.</p>
              <div className="flex flex-wrap gap-2">{[["none", "Not contacted"], ["contacted", "Contacted"], ["converted", "Converted"]].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={(r.crm?.status ?? "none") === k} onClick={() => save.mutate({ status: k })} className={`${pill} ${(r.crm?.status ?? "none") === k ? "bg-primary text-white" : "border border-slate-200 bg-white/80 text-slate-600"}`}>{l}</button>))}</div>
              <label className="block text-xs font-bold text-slate-600">Follow-up date <input type="date" value={follow ?? r.crm?.follow ?? ""} onChange={(e) => setFollow(e.target.value)} onBlur={() => follow !== null && save.mutate({ followUp: follow })} className="ml-2 rounded-xl border border-slate-200 bg-white px-2 py-1 text-xs font-normal" /></label>
              <textarea aria-label="Private notes" rows={3} maxLength={2000} value={notes ?? r.crm?.notes ?? ""} onChange={(e) => setNotes(e.target.value)} placeholder="Private notes (max 2000 characters)" className="w-full rounded-xl border border-slate-200 bg-white p-2 text-sm" />
              <button type="button" disabled={notes === null || save.isPending} onClick={() => save.mutate({ notes })} className={`${pill} bg-primary text-white disabled:opacity-40`}>{save.isPending ? "Saving…" : "Save notes"}</button>
              {save.isSuccess && <span role="status" className="ml-2 text-xs text-emerald-600">Saved</span>}
              {save.error && <p role="alert" className="text-xs text-red-600">{(save.error as Error).message}</p>}
            </div>
          </Section>
        </>)}
      </State>
    </div>
  );
}

/* ───────────── Leads ───────────── */
function Leads({ open }: { open: (vid: string) => void }) {
  const [cat, setCat] = useState("All");
  const q = useQuery({ queryKey: ["admin", "intel", "leads"], queryFn: () => call("intel-leads"), retry: false });
  const rows = ((q.data?.leads ?? []) as Json[]).filter((l) => cat === "All" || l.category === cat);
  const tone = (c: string) => (c === "Hot" ? "bg-red-100 text-red-700" : c === "Warm" ? "bg-amber-100 text-amber-700" : c === "Converted" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {["All", "Hot", "Warm", "Cold", "Converted"].map((c) => <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={`${pill} ${cat === c ? "bg-primary text-white" : "border border-slate-200 bg-white/80 text-slate-600"}`}>{c}</button>)}
        <a href="/api/admin/intel-leads-export" className={`${pill} ml-auto inline-flex items-center gap-1 border border-slate-200 bg-white/80 text-slate-700`}><Download className="h-3.5 w-3.5" /> Export CSV</a>
      </div>
      <p className="text-xs text-slate-500">Based on the 100 most recently active visitors who opted in. The export holds only what visitors chose to share, and never your private notes. Nothing is sent to anyone.</p>
      <State q={q} empty={!q.isLoading && !q.error && rows.length === 0}>
        <div className="space-y-2">{rows.map((l) => (
          <button key={l.vid} type="button" onClick={() => open(l.vid)} className={`${card} flex w-full items-center justify-between gap-3 text-left`}>
            <div className="min-w-0">
              <p className="font-bold text-slate-900">Visitor #{l.number ?? "?"} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-bold ${tone(l.category)}`}>{l.category}</span> <span className="text-xs font-normal text-slate-500">{l.stage}</span></p>
              <p className="truncate text-xs text-slate-500">Likely: {l.estimatedIntent.label} ({l.estimatedIntent.level}) · {place(l)}</p>
              {l.followUp && <p className={`text-xs ${l.followUpDue ? "font-bold text-red-600" : "text-slate-500"}`}>Follow up {l.followUp}{l.followUpDue ? " — due" : ""}</p>}
            </div>
            <div className="shrink-0 text-right"><p className="text-xl font-extrabold tabular-nums">{l.score}</p><p className="text-xs text-slate-400">{when(l.lastSeen)}</p></div>
          </button>))}</div>
      </State>
    </div>
  );
}

/* ───────────── Privacy requests ───────────── */
function Requests() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "intel", "dsr"], queryFn: () => call("intel-dsr"), retry: false });
  const done = useMutation({ mutationFn: (id: string) => call("intel-dsr-resolve", { body: { id } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "intel", "dsr"] }) });
  const erase = useMutation({ mutationFn: (vid: string) => call("intel-erase", { body: { vid } }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "intel"] }) });
  const rows: Json[] = q.data?.requests ?? [];
  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">Access, correction and deletion requests from visitors who no longer have their browser ID. Verify the requester (e.g. reply to the email) before acting. Matches are found by the contact details they gave.</p>
      <State q={q} empty={!q.isLoading && !q.error && rows.length === 0}>
        <div className="space-y-2">{rows.map((r) => (
          <div key={r.id} className={card}>
            <p className="text-sm font-bold capitalize">{r.kind} request <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${r.status === "done" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>{r.status}</span></p>
            <p className="text-xs text-slate-500">{when(r.at)}{r.email ? ` · ${r.email}` : ""}{r.whatsapp ? ` · +${r.whatsapp}` : ""}</p>
            {r.message && <p className="mt-1 text-sm">{r.message}</p>}
            {r.status !== "done" && <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">{r.matchedVisitors.length ? `Possible matches: ${r.matchedVisitors.length}` : "No visitor record matched these details"}</span>
              {r.kind === "deletion" && r.matchedVisitors.map((v: string, i: number) => <button key={v} type="button" onClick={() => { if (window.confirm("Erase this matched visitor? Only do this after verifying the requester.")) erase.mutate(v); }} className={`${pill} border border-red-200 text-red-600`}>Erase match {i + 1}</button>)}
              <button type="button" onClick={() => done.mutate(r.id)} className={`${pill} bg-primary text-white`}>Mark handled</button>
            </div>}
          </div>))}</div>
      </State>
    </div>
  );
}

/* ───────────── Shell ───────────── */
const VIEWS = [["overview", "Overview"], ["live", "Live"], ["visitors", "Visitors"], ["leads", "Leads"], ["requests", "Privacy requests"]] as const;
export default function IntelPanel({ onLogout }: { onLogout: () => void }) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>("overview");
  const [vid, setVid] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Intelligence sections">
        {VIEWS.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={view === k && !vid} onClick={() => { setView(k); setVid(null); }} className={`${pill} ${view === k && !vid ? "bg-primary text-white" : "border border-slate-200 bg-white/80 text-slate-600"}`}>{l}</button>)}
        <button type="button" onClick={onLogout} className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/80 px-4 py-1.5 text-xs font-bold text-slate-600"><LogOut className="h-3.5 w-3.5" /> Log out</button>
      </div>
      {vid ? <Profile vid={vid} back={() => setVid(null)} onLogout={onLogout} /> : (
        <>
          {view === "overview" && <Overview />}
          {view === "live" && <Live open={setVid} />}
          {view === "visitors" && <Visitors open={setVid} />}
          {view === "leads" && <Leads open={setVid} />}
          {view === "requests" && <Requests />}
        </>
      )}
    </div>
  );
}
