import { useMemo, useState, type ReactNode } from "react";
import { pushToServer, useServerList } from "./serverSync";
import { toast } from "sonner";
import { SiWhatsapp } from "react-icons/si";
import { Download, FilePlus2, Link2, Loader2, LogOut, Plus, Save, Trash2 } from "lucide-react";
import { istToday } from "../../../shared/booking";
import {
  MAX_GROUPS, MAX_ITEMS, STATUSES, bookStorePreset, nextQuotationNumber, normalizeQuotation, percentTotal, splitMilestones, sumItems, validateQuotation, type Quotation,
} from "../../../shared/quotation";
import { formatINR } from "../../../shared/servicePricing";
import { TEMPLATES, fromTemplate, type TemplateId } from "../../../shared/quotationTemplates";
import { clientLink, encodeQuotation, fitsInQr } from "../../../shared/quotationLink";

/**
 * "Quotations" tab of the admin dashboard: build a client quotation (scope, pricing, payment split, timeline, terms),
 * preview the totals, then download the PDF or send it on WhatsApp. Everything runs in the browser behind the admin
 * login; saved quotations are stored on the server (os:quotes) with a browser cache.
 */

const KEY = "admin:quotations:v1";
const card = "rounded-3xl border border-white/60 bg-white/70 p-5 shadow-xl backdrop-blur-xl";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const small = "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-primary";

const load = (): Quotation[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.map(normalizeQuotation) : []; } catch { return []; } };
const persist = (list: Quotation[]) => { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 60))); } catch { /* storage full/blocked */ } };
const total = (q: Quotation) => sumItems(q.items);

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">{label}</span>{children}</label>;
}

export default function QuotationsPanel({ onLogout }: { onLogout: () => void }) {
  const [history, setHistory] = useState<Quotation[]>(load);
  useServerList<Quotation>("quotes", history, (x) => x.number, (m) => { const n = m.map(normalizeQuotation); setHistory(n); persist(n); });
  const fresh = (h = history) => bookStorePreset(istToday(), nextQuotationNumber(istToday(), h.map((x) => x.number)));
  const [q, setQ] = useState<Quotation>(() => fresh());
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ url: string; qr: string | null } | null>(null);
  const set = <K extends keyof Quotation>(k: K, v: Quotation[K]) => setQ((x) => ({ ...x, [k]: v }));
  const upd = <T,>(k: keyof Quotation, i: number, patch: Partial<T>) => setQ((x) => ({ ...x, [k]: (x[k] as T[]).map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const del = (k: keyof Quotation, i: number) => setQ((x) => ({ ...x, [k]: (x[k] as unknown[]).filter((_, j) => j !== i) }));
  const add = (k: keyof Quotation, row: unknown) => setQ((x) => ({ ...x, [k]: [...(x[k] as unknown[]), row] }));

  const pays = useMemo(() => splitMilestones(total(q), q.milestones), [q]);
  const pct = percentTotal(q.milestones);
  const problems = useMemo(() => validateQuotation(q), [q]);

  const save = () => {
    const next = [q, ...history.filter((h) => h.number !== q.number)];
    setHistory(next); persist(next); pushToServer("os-quote", { op: "save", quotation: q }); toast.success(`Saved ${q.number}`);
  };
  const newOne = () => { setQ(fresh()); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const remove = (n: string) => { const next = history.filter((h) => h.number !== n); setHistory(next); persist(next); pushToServer("os-quote", { op: "delete", number: n }); };

  const makeFile = async () => {
    const { buildQuotationPdf } = await import("@/lib/quotationPdf");
    let online: string | undefined;
    try { online = clientLink(window.location.origin, await encodeQuotation(q)); } catch { online = undefined; }
    const bytes = await buildQuotationPdf(q, "/signature.png", online);
    const name = `${q.number}${q.clientName ? `-${q.clientName.trim().replace(/[^A-Za-z0-9]+/g, "-")}` : ""}.pdf`;
    // Copy into a plain ArrayBuffer-backed array so it satisfies the strict BlobPart type.
    return new File([new Uint8Array(bytes)], name, { type: "application/pdf" });
  };
  const guard = () => { if (problems.length) { toast.error(problems[0]); return false; } return true; };

  const download = async () => {
    if (!guard()) return;
    setBusy(true);
    try {
      const file = await makeFile();
      const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      save();
    } catch { toast.error("Couldn't build the PDF."); } finally { setBusy(false); }
  };

  const makeLink = async () => {
    if (!guard()) return;
    try {
      const next = q.status === "draft" ? { ...q, status: "sent" as const } : q;
      const url = clientLink(window.location.origin, await encodeQuotation(next));
      let qr: string | null = null;
      if (fitsInQr(url)) { const QRCode = (await import("qrcode")).default; qr = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, scale: 8 }); }
      if (q.status === "draft") set("status", "sent");
      setShare({ url, qr });
      try { await navigator.clipboard.writeText(url); toast.success("Link copied."); } catch { /* clipboard blocked: the link is shown below */ }
    } catch { toast.error("Couldn't create the link."); }
  };

  const whatsapp = async () => {
    if (!guard()) return;
    setBusy(true);
    try {
      const file = await makeFile();
      let shareUrl = "";
      try { shareUrl = clientLink(window.location.origin, await encodeQuotation(q)); } catch { shareUrl = ""; }
      const text = `Hello${q.clientName ? ` ${q.clientName}` : ""}, please find the quotation ${q.number} for "${q.title}" (total ${formatINR(total(q))}).${shareUrl ? ` View it online: ${shareUrl}` : ""} Feel free to reply here with any questions.`;
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); }
      else {
        const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
        window.open(`https://wa.me/${q.clientPhone ? `91${q.clientPhone}` : ""}?text=${encodeURIComponent(text)}`, "_blank", "noopener");
        toast.message("PDF downloaded — attach it in the WhatsApp chat.");
      }
      save();
    } catch (e) { if ((e as Error).name !== "AbortError") toast.error("Couldn't share the PDF."); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-serif text-2xl font-black uppercase text-slate-900">Quotations</h2>
          <p className="text-sm text-slate-500">Build a client quotation, download the PDF or send it on WhatsApp.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={newOne} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700"><FilePlus2 className="h-4 w-4" />New</button>
        </div>
      </div>

      <section className={card}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Start from a template">
            <select className={input} defaultValue="" onChange={(e) => { const id = e.target.value as TemplateId; if (!id) return; const keep = { clientName: q.clientName, clientCompany: q.clientCompany, clientPhone: q.clientPhone, clientEmail: q.clientEmail }; setQ({ ...fromTemplate(id, q.date, q.number), ...keep }); e.target.value = ""; toast.success("Template loaded — client details kept"); }}>
              <option value="">Choose a template…</option>
              {TEMPLATES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className={input} value={q.status} onChange={(e) => set("status", e.target.value as Quotation["status"])}>
              {STATUSES.map((st) => <option key={st} value={st}>{st[0].toUpperCase() + st.slice(1)}</option>)}
            </select>
          </Field>
        </div>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Client &amp; project</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client name"><input className={input} value={q.clientName} maxLength={80} onChange={(e) => set("clientName", e.target.value)} /></Field>
          <Field label="Business / company"><input className={input} value={q.clientCompany} maxLength={80} onChange={(e) => set("clientCompany", e.target.value)} /></Field>
          <Field label="WhatsApp (10 digits)"><input className={input} inputMode="numeric" value={q.clientPhone} maxLength={10} onChange={(e) => set("clientPhone", e.target.value.replace(/\D/g, ""))} /></Field>
          <Field label="Email"><input className={input} type="email" value={q.clientEmail} maxLength={120} onChange={(e) => set("clientEmail", e.target.value)} /></Field>
          <Field label="Project title"><input className={input} value={q.title} maxLength={120} onChange={(e) => set("title", e.target.value)} /></Field>
          <Field label="Subtitle"><input className={input} value={q.subtitle} maxLength={160} onChange={(e) => set("subtitle", e.target.value)} /></Field>
          <Field label="Quotation no."><input className={input} value={q.number} maxLength={24} onChange={(e) => set("number", e.target.value)} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><input className={input} type="date" value={q.date} onChange={(e) => set("date", e.target.value)} /></Field>
            <Field label="Valid (days)"><input className={input} inputMode="numeric" value={q.validDays} onChange={(e) => set("validDays", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
          </div>
        </div>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Scope of work</h3>
        <textarea className={`${input} mb-3`} rows={3} value={q.intro} maxLength={600} onChange={(e) => set("intro", e.target.value)} />
        {q.modules.map((m, i) => (
          <div key={i} className="mb-2 grid gap-2 sm:grid-cols-[180px_1fr_auto]">
            <input className={small} placeholder="Module" value={m.name} maxLength={60} onChange={(e) => upd("modules", i, { name: e.target.value })} />
            <textarea className={small} rows={2} placeholder="Inclusions" value={m.details} maxLength={600} onChange={(e) => upd("modules", i, { details: e.target.value })} />
            <button aria-label="Remove module" onClick={() => del("modules", i)} className="self-start rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button onClick={() => add("modules", { name: "", details: "" })} className="mt-1 inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add module</button>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Pricing</h3>
        {q.items.map((r, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[200px_1fr_110px_auto]">
            <input className={small} placeholder="Item" value={r.item} maxLength={80} onChange={(e) => upd("items", i, { item: e.target.value })} />
            <input className={`${small} col-span-2 sm:col-span-1 sm:order-none order-last`} placeholder="Basis" value={r.basis} maxLength={120} onChange={(e) => upd("items", i, { basis: e.target.value })} />
            <input className={small} inputMode="numeric" placeholder="₹" value={r.amount || ""} onChange={(e) => upd("items", i, { amount: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            <button aria-label="Remove row" onClick={() => del("items", i)} className="rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        {q.items.length < MAX_ITEMS && <button onClick={() => add("items", { item: "", basis: "", amount: 0 })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add row</button>}
        <p className="mt-3 text-right text-lg font-black text-slate-900">Total {formatINR(total(q))}</p>
        <h4 className="mb-2 mt-5 text-xs font-bold uppercase tracking-wider text-slate-500">Monthly services (optional)</h4>
        {q.recurring.map((r, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[200px_1fr_110px_auto]">
            <input className={small} placeholder="Service" value={r.item} maxLength={80} onChange={(e) => upd("recurring", i, { item: e.target.value })} />
            <input className={`${small} col-span-2 sm:col-span-1 order-last sm:order-none`} placeholder="Included" value={r.basis} maxLength={120} onChange={(e) => upd("recurring", i, { basis: e.target.value })} />
            <input className={small} inputMode="numeric" placeholder="₹ / month" value={r.amount || ""} onChange={(e) => upd("recurring", i, { amount: Number(e.target.value.replace(/\D/g, "")) || 0 })} />
            <button aria-label="Remove monthly row" onClick={() => del("recurring", i)} className="rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button onClick={() => add("recurring", { item: "", basis: "", amount: 0 })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add monthly service</button>
        <textarea className={`${input} mt-2`} rows={2} value={q.commercialNote} maxLength={400} onChange={(e) => set("commercialNote", e.target.value)} />
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Payment schedule</h3>
        {q.milestones.map((m, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_70px_90px_auto] items-center gap-2">
            <input className={small} value={m.label} maxLength={80} onChange={(e) => upd("milestones", i, { label: e.target.value })} />
            <input className={small} inputMode="numeric" value={m.percent} onChange={(e) => upd("milestones", i, { percent: Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0) })} aria-label="Percent" />
            <span className="text-right text-sm font-bold tabular-nums">{formatINR(pays[i]?.amount ?? 0)}</span>
            <button aria-label="Remove milestone" onClick={() => del("milestones", i)} className="rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <div className="flex items-center justify-between">
          <button onClick={() => add("milestones", { label: "", percent: 0 })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add milestone</button>
          <span className={`text-sm font-bold ${pct === 100 ? "text-emerald-600" : "text-rose-600"}`}>{pct}% of 100%</span>
        </div>
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Timeline</h3>
        {q.timeline.map((t, i) => (
          <div key={i} className="mb-2 grid grid-cols-[1fr_110px_auto] gap-2">
            <input className={small} value={t.phase} maxLength={140} onChange={(e) => upd("timeline", i, { phase: e.target.value })} />
            <input className={small} value={t.duration} maxLength={30} onChange={(e) => upd("timeline", i, { duration: e.target.value })} />
            <button aria-label="Remove phase" onClick={() => del("timeline", i)} className="rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <button onClick={() => add("timeline", { phase: "", duration: "" })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add phase</button>
        <textarea className={`${input} mt-2`} rows={2} value={q.timelineNote} maxLength={400} onChange={(e) => set("timelineNote", e.target.value)} />
      </section>

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Terms &amp; conditions</h3>
        <p className="mb-3 text-xs text-slate-500">Grouped into legal-style sections. The "valid for {q.validDays} days" line is added automatically. Have a lawyer review these once before relying on them.</p>
        {q.termGroups.map((g, gi) => (
          <div key={gi} className="mb-4 rounded-2xl border border-slate-200 bg-white/60 p-3">
            <div className="mb-2 flex gap-2">
              <input className={`${small} font-bold`} value={g.heading} maxLength={60} onChange={(e) => upd("termGroups", gi, { heading: e.target.value })} />
              <button aria-label="Remove group" onClick={() => del("termGroups", gi)} className="rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
            </div>
            {g.points.map((t, pi) => (
              <div key={pi} className="mb-2 grid grid-cols-[1fr_auto] gap-2">
                <textarea className={small} rows={2} value={t} maxLength={500} onChange={(e) => upd("termGroups", gi, { points: g.points.map((v, j) => (j === pi ? e.target.value : v)) })} />
                <button aria-label="Remove point" onClick={() => upd("termGroups", gi, { points: g.points.filter((_, j) => j !== pi) })} className="self-start rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </div>
            ))}
            <button onClick={() => upd("termGroups", gi, { points: [...g.points, ""] })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add point</button>
          </div>
        ))}
        {q.termGroups.length < MAX_GROUPS && <button onClick={() => add("termGroups", { heading: "", points: [""] })} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />Add group</button>}
        <label className="mt-4 flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={q.signed} onChange={(e) => set("signed", e.target.checked)} /> Print my signature on the PDF
        </label>
      </section>

      <div className="sticky bottom-3 z-10 rounded-3xl border border-white/60 bg-white/90 p-3 shadow-xl backdrop-blur-xl">
        {problems.length > 0 && <p className="mb-2 px-1 text-sm font-medium text-rose-600">{problems[0]}</p>}
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={download} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download PDF
          </button>
          <button disabled={busy} onClick={whatsapp} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"><SiWhatsapp className="h-4 w-4" />WhatsApp</button>
          <button onClick={makeLink} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><Link2 className="h-4 w-4" />Client link</button>
          <button onClick={save} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><Save className="h-4 w-4" />Save</button>
        </div>
      </div>

      {share && (
        <section className={`${card} text-center`}>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Client link &amp; QR</h3>
          <p className="mb-3 text-sm text-slate-600">The client scans this QR (or opens the link) and sees the quotation online. No paper needed.</p>
          {share.qr ? <img src={share.qr} alt="QR code that opens the quotation online" className="mx-auto h-56 w-56 rounded-2xl border border-slate-200 bg-white p-2" /> : <p className="mb-3 text-sm font-medium text-amber-700">This quotation is too long for a scannable QR. Send the link instead.</p>}
          <input readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} className={`${small} mt-3 text-xs`} aria-label="Client link" />
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button onClick={() => { void navigator.clipboard?.writeText(share.url); toast.success("Link copied."); }} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700">Copy link</button>
            {share.qr && <a href={share.qr} download={`${q.number}-qr.png`} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700">Download QR</a>}
            <a href={`https://wa.me/${q.clientPhone ? `91${q.clientPhone}` : ""}?text=${encodeURIComponent(`Hello${q.clientName ? ` ${q.clientName}` : ""}, here is your quotation ${q.number}: ${share.url}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Send on WhatsApp</a>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Saved in this browser</h3>
          <ul className="divide-y divide-slate-100">
            {history.map((h) => (
              <li key={h.number} className="flex items-center justify-between gap-3 py-2.5">
                <button className="min-w-0 text-left" onClick={() => { setQ(h); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <span className="block truncate text-sm font-bold text-slate-900">{h.number} · {h.clientName || "No client name"}</span>
                  <span className="block truncate text-xs text-slate-500">{h.status} · {h.title} · {formatINR(total(h))} · {h.date}</span>
                </button>
                <button aria-label={`Delete ${h.number}`} onClick={() => remove(h.number)} className="shrink-0 rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
