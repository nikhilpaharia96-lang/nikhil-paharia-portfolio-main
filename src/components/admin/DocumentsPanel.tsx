import { pushToServer, useServerList } from "./serverSync";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { SiWhatsapp } from "react-icons/si";
import { Bell, Download, FilePlus2, Link2, Loader2, LogOut, Plus, Save, Trash2 } from "lucide-react";
import { istToday } from "../../../shared/booking";
import { DOC_LABEL, applyQuotation, invoiceTotals, isPolicy, newDoc, reminderText, rs, splitMilestonesSafe, summarize, toSpec, validateDoc, type Doc, type DocLine, type DocType } from "../../../shared/documents";
import { normalizeQuotation, type Quotation } from "../../../shared/quotation";
import { docLink, encodeDoc } from "../../../shared/docLink";
import { fitsInQr } from "../../../shared/quotationLink";

/**
 * "Documents" tab: invoice, receipt, service agreement, NDA, handover certificate and the three store policies.
 * Browser-only (admin login gates the page); saved copies live in this browser's localStorage. Can be filled from a saved quotation.
 */

const KEY = "admin:documents:v1";
const QKEY = "admin:quotations:v1";
const card = "rounded-3xl border border-white/60 bg-white/70 p-5 shadow-xl backdrop-blur-xl";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const small = "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-primary";
const TYPES = Object.keys(DOC_LABEL) as DocType[];

const loadDocs = (): Doc[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const loadQuotes = (): Quotation[] => { try { const v = JSON.parse(localStorage.getItem(QKEY) || "[]"); return Array.isArray(v) ? v.map(normalizeQuotation) : []; } catch { return []; } };
const persist = (l: Doc[]) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 100))); } catch { /* blocked */ } };
const idOf = (d: Doc) => (isPolicy(d.type) ? `${d.type}:${d.business}` : d.number);

function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <label className={`block ${className}`}><span className="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-500">{label}</span>{children}</label>;
}
const Rm = ({ onClick, label }: { onClick: () => void; label: string }) => <button aria-label={label} onClick={onClick} className="shrink-0 rounded-lg p-2 text-rose-500"><Trash2 className="h-4 w-4" /></button>;
const Add = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button onClick={onClick} className="inline-flex items-center gap-1 text-sm font-bold text-primary"><Plus className="h-4 w-4" />{children}</button>;

function ItemsEditor({ items, onChange, amountLabel = "₹" }: { items: DocLine[]; onChange: (v: DocLine[]) => void; amountLabel?: string }) {
  return (
    <>
      {items.map((r, i) => (
        <div key={i} className="mb-2 grid grid-cols-[1fr_110px_auto] gap-2">
          <input className={small} placeholder="Description" value={r.item} maxLength={140} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, item: e.target.value } : x)))} />
          <input className={small} inputMode="numeric" placeholder={amountLabel} value={r.amount || ""} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} />
          <Rm label="Remove row" onClick={() => onChange(items.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Add onClick={() => onChange([...items, { item: "", amount: 0 }])}>Add row</Add>
    </>
  );
}

function Summary({ docs, quotes }: { docs: Doc[]; quotes: Quotation[] }) {
  const s = summarize(quotes, docs);
  const tile = (k: string, v: string, hint?: string) => <div className="rounded-2xl bg-white/70 p-3"><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{k}</p><p className="text-lg font-black text-slate-900">{v}</p>{hint && <p className="text-[11px] text-slate-500">{hint}</p>}</div>;
  return (
    <section className={card}>
      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Overview (saved in this browser)</h3>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tile("Quotations", String(s.quotes.total), `${s.quotes.sent} sent · ${s.quotes.accepted} accepted · ${s.quotes.declined} declined`)}
        {tile("Open value", rs(s.quotes.openValue), "sent, awaiting reply")}
        {tile("Won value", rs(s.quotes.wonValue), "accepted quotations")}
        {tile("Invoiced", rs(s.invoiced))}
        {tile("Received", rs(s.received), "from saved receipts")}
        {tile("Pending (approx.)", rs(s.pending), "invoiced minus received")}
      </div>
    </section>
  );
}

export default function DocumentsPanel({ onLogout }: { onLogout: () => void }) {
  const [history, setHistory] = useState<Doc[]>(loadDocs);
  useServerList<Doc>("docs", history, idOf, (m) => { setHistory(m); persist(m); });
  const [d, setD] = useState<Doc>(() => newDoc("invoice", istToday(), loadDocs().map((x) => x.number)));
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<{ url: string; qr: string | null } | null>(null);
  const quotes = useMemo(loadQuotes, []);
  const set = <K extends keyof Doc>(k: K, v: Doc[K]) => setD((x) => ({ ...x, [k]: v }));
  const problems = useMemo(() => validateDoc(d), [d]);
  const policy = isPolicy(d.type);

  const switchType = (t: DocType) => { setShare(null); setD(newDoc(t, istToday(), history.map((x) => x.number))); };
  const save = () => { const next = [d, ...history.filter((h) => idOf(h) !== idOf(d))]; setHistory(next); persist(next); pushToServer("os-doc", { op: "save", doc: d }); toast.success(`Saved ${policy ? DOC_LABEL[d.type] : d.number}`); };
  const guard = () => { if (problems.length) { toast.error(problems[0]); return false; } return true; };

  const makeFile = async () => {
    const [{ buildDocPdf }] = await Promise.all([import("@/lib/docPdf")]);
    let online: string | undefined;
    try { online = docLink(window.location.origin, await encodeDoc(d)); } catch { online = undefined; }
    const bytes = await buildDocPdf(toSpec(d), "/signature.png", online);
    const who = (policy ? d.business : d.clientName || d.clientCompany).trim().replace(/[^A-Za-z0-9]+/g, "-");
    return new File([new Uint8Array(bytes)], `${policy ? d.type : d.number}${who ? `-${who}` : ""}.pdf`, { type: "application/pdf" });
  };
  const download = async () => {
    if (!guard()) return; setBusy(true);
    try { const f = await makeFile(); const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); save(); }
    catch { toast.error("Couldn't build the PDF."); } finally { setBusy(false); }
  };
  const makeLink = async () => {
    if (!guard()) return;
    try {
      const url = docLink(window.location.origin, await encodeDoc(d));
      let qr: string | null = null;
      if (fitsInQr(url)) { const QRCode = (await import("qrcode")).default; qr = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, scale: 8 }); }
      setShare({ url, qr });
      try { await navigator.clipboard.writeText(url); toast.success("Link copied."); } catch { /* clipboard blocked: the link is shown below */ }
    } catch { toast.error("Couldn't create the link."); }
  };

  const whatsapp = async () => {
    if (!guard()) return; setBusy(true);
    try {
      const f = await makeFile();
      let link = "";
      try { link = docLink(window.location.origin, await encodeDoc(d)); } catch { link = ""; }
      const text = `Hello${d.clientName ? ` ${d.clientName}` : ""}, please find the ${DOC_LABEL[d.type].toLowerCase()}${d.number ? ` ${d.number}` : ""}${d.projectTitle && !policy ? ` for "${d.projectTitle}"` : ""}.${link ? ` View it online: ${link}` : ""}`;
      if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], text });
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); window.open(`https://wa.me/${d.clientPhone ? `91${d.clientPhone}` : ""}?text=${encodeURIComponent(text)}`, "_blank", "noopener"); toast.message("PDF downloaded — attach it in the WhatsApp chat."); }
      save();
    } catch (e) { if ((e as Error).name !== "AbortError") toast.error("Couldn't share the PDF."); } finally { setBusy(false); }
  };

  const T = d.type;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-serif text-2xl font-black uppercase text-slate-900">Documents</h2><p className="text-sm text-slate-500">Invoice, receipt, agreement, NDA, handover and store policies.</p></div>
        <div className="flex gap-2">
          <button onClick={() => switchType(T)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700"><FilePlus2 className="h-4 w-4" />Reset</button>
        </div>
      </div>

      <Summary docs={history} quotes={quotes} />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Document type">
        {TYPES.map((t) => <button key={t} role="tab" aria-selected={T === t} onClick={() => switchType(t)} className={`rounded-full px-4 py-2 text-sm font-bold ${T === t ? "bg-primary text-white" : "border border-slate-200 bg-white text-slate-700"}`}>{DOC_LABEL[t]}</button>)}
      </div>

      {!policy && quotes.length > 0 && T !== "nda" && T !== "brief" && (
        <section className={card}>
          <Field label="Fill from a saved quotation">
            <select className={input} defaultValue="" onChange={(e) => { const q = quotes.find((x) => x.number === e.target.value); if (q) { setD((x) => applyQuotation(x, q)); toast.success(`Filled from ${q.number}`); } }}>
              <option value="">Choose…</option>
              {quotes.map((q) => <option key={q.number} value={q.number}>{q.number} · {q.clientName || "No client"} · {q.title}</option>)}
            </select>
          </Field>
        </section>
      )}

      <section className={card}>
        <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">{policy ? "Business" : "Client"}</h3>
        {policy ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Business / store name"><input className={input} value={d.business} maxLength={80} onChange={(e) => set("business", e.target.value)} /></Field>
            <Field label="Website"><input className={input} value={d.site} maxLength={80} placeholder="www.example.com" onChange={(e) => set("site", e.target.value)} /></Field>
            <Field label="Contact email"><input className={input} type="email" value={d.email} maxLength={120} onChange={(e) => set("email", e.target.value)} /></Field>
            <Field label="Contact phone"><input className={input} inputMode="numeric" value={d.phone} maxLength={10} onChange={(e) => set("phone", e.target.value.replace(/\D/g, ""))} /></Field>
            <Field label="Address" className="sm:col-span-2"><input className={input} value={d.address} maxLength={200} onChange={(e) => set("address", e.target.value)} /></Field>
            <Field label="Effective date"><input className={input} type="date" value={d.date} onChange={(e) => set("date", e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Client name"><input className={input} value={d.clientName} maxLength={80} onChange={(e) => set("clientName", e.target.value)} /></Field>
            <Field label="Business / company"><input className={input} value={d.clientCompany} maxLength={80} onChange={(e) => set("clientCompany", e.target.value)} /></Field>
            <Field label="WhatsApp (10 digits)"><input className={input} inputMode="numeric" value={d.clientPhone} maxLength={10} onChange={(e) => set("clientPhone", e.target.value.replace(/\D/g, ""))} /></Field>
            <Field label="Email"><input className={input} type="email" value={d.clientEmail} maxLength={120} onChange={(e) => set("clientEmail", e.target.value)} /></Field>
            <Field label="Address" className="sm:col-span-2"><input className={input} value={d.clientAddress} maxLength={200} onChange={(e) => set("clientAddress", e.target.value)} /></Field>
            <Field label="Project"><input className={input} value={d.projectTitle} maxLength={120} onChange={(e) => set("projectTitle", e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Number"><input className={input} value={d.number} maxLength={24} onChange={(e) => set("number", e.target.value)} /></Field>
              <Field label="Date"><input className={input} type="date" value={d.date} onChange={(e) => set("date", e.target.value)} /></Field>
            </div>
          </div>
        )}
      </section>

      {T === "invoice" && (() => { const t = invoiceTotals(d); return (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Invoice items</h3>
          <ItemsEditor items={d.items} onChange={(v) => set("items", v)} />
          <div className="mt-3 grid gap-3 sm:grid-cols-4">
            <Field label="Tax %"><input className={input} inputMode="decimal" value={d.taxPercent} onChange={(e) => set("taxPercent", Math.min(100, Number(e.target.value.replace(/[^\d.]/g, "")) || 0))} /></Field>
            <Field label="Tax name"><input className={input} value={d.taxLabel} maxLength={12} onChange={(e) => set("taxLabel", e.target.value)} /></Field>
            <Field label="Already paid ₹"><input className={input} inputMode="numeric" value={d.paid || ""} onChange={(e) => set("paid", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Due in (days)"><input className={input} inputMode="numeric" value={d.dueDays} onChange={(e) => set("dueDays", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
          </div>
          <p className="mt-3 text-right text-sm text-slate-600">Total {rs(t.total)} · <b className="text-slate-900">Balance due {rs(t.balance)}</b></p>
          <Field label="Payment details (UPI ID / bank account)" className="mt-3"><textarea className={input} rows={2} value={d.paymentDetails} maxLength={400} onChange={(e) => set("paymentDetails", e.target.value)} /></Field>
          <Field label="UPI ID (prints a scan-to-pay QR)" className="mt-3"><input className={input} value={d.upi} maxLength={60} placeholder="name@bank" onChange={(e) => set("upi", e.target.value.trim())} /></Field>
          <Field label="Note" className="mt-3"><input className={input} value={d.notes} maxLength={200} onChange={(e) => set("notes", e.target.value)} /></Field>
          <button onClick={() => { if (!d.clientName && !d.clientCompany) { toast.error("Add the client's name first."); return; } window.open(`https://wa.me/${d.clientPhone ? `91${d.clientPhone}` : ""}?text=${encodeURIComponent(reminderText(d, istToday()))}`, "_blank", "noopener"); }} className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700"><Bell className="h-4 w-4" />Send payment reminder on WhatsApp</button>
        </section>); })()}

      {(T === "proposal" || T === "change") && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">{T === "proposal" ? "Investment" : "Extra cost"}</h3>
          <ItemsEditor items={d.items} onChange={(v) => set("items", v)} />
          {T === "change" && (
            <div className="mt-3 grid gap-3">
              <Field label="Requested change"><textarea className={input} rows={3} value={d.notes} maxLength={800} onChange={(e) => set("notes", e.target.value)} /></Field>
              <Field label="Timeline impact"><input className={input} value={d.deliveryTime} maxLength={60} onChange={(e) => set("deliveryTime", e.target.value)} /></Field>
            </div>
          )}
        </section>
      )}

      {T === "amc" && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Maintenance plan</h3>
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <Field label="Monthly fee ₹"><input className={input} inputMode="numeric" value={d.fee || ""} onChange={(e) => set("fee", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Months"><input className={input} inputMode="numeric" value={d.months} onChange={(e) => set("months", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Start date"><input className={input} type="date" value={d.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
          </div>
          <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Services included</h4>
          {d.deliverables.map((t, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_auto] gap-2">
              <input className={small} value={t} maxLength={200} onChange={(e) => set("deliverables", d.deliverables.map((x, j) => (j === i ? e.target.value : x)))} />
              <Rm label="Remove" onClick={() => set("deliverables", d.deliverables.filter((_, j) => j !== i))} />
            </div>
          ))}
          <Add onClick={() => set("deliverables", [...d.deliverables, ""])}>Add</Add>
        </section>
      )}

      {T === "receipt" && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Payment received</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Towards" className="sm:col-span-2"><input className={input} value={d.towards} maxLength={160} onChange={(e) => set("towards", e.target.value)} /></Field>
            <Field label="Amount received ₹"><input className={input} inputMode="numeric" value={d.amount || ""} onChange={(e) => set("amount", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Mode"><select className={input} value={d.mode} onChange={(e) => set("mode", e.target.value)}>{["UPI", "Bank transfer", "Razorpay", "Cash", "Cheque"].map((m) => <option key={m}>{m}</option>)}</select></Field>
            <Field label="Reference / UTR"><input className={input} value={d.reference} maxLength={60} onChange={(e) => set("reference", e.target.value)} /></Field>
            <Field label="Project total ₹ (0 to hide)"><input className={input} inputMode="numeric" value={d.totalProject || ""} onChange={(e) => set("totalProject", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Paid earlier ₹"><input className={input} inputMode="numeric" value={d.previouslyPaid || ""} onChange={(e) => set("previouslyPaid", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
          </div>
        </section>
      )}

      {T === "agreement" && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Agreement details</h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Project fee ₹"><input className={input} inputMode="numeric" value={d.fee || ""} onChange={(e) => set("fee", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
            <Field label="Start date"><input className={input} type="date" value={d.startDate} onChange={(e) => set("startDate", e.target.value)} /></Field>
            <Field label="Delivery time"><input className={input} value={d.deliveryTime} maxLength={40} onChange={(e) => set("deliveryTime", e.target.value)} /></Field>
          </div>
          <Field label="Scope summary" className="mt-3"><textarea className={input} rows={3} value={d.scope} maxLength={800} onChange={(e) => set("scope", e.target.value)} /></Field>
          <h4 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">Payment milestones</h4>
          {d.milestones.map((m, i) => (
            <div key={i} className="mb-2 grid grid-cols-[1fr_70px_90px_auto] items-center gap-2">
              <input className={small} value={m.label} maxLength={80} onChange={(e) => set("milestones", d.milestones.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input className={small} inputMode="numeric" value={m.percent} onChange={(e) => set("milestones", d.milestones.map((x, j) => (j === i ? { ...x, percent: Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0) } : x)))} />
              <span className="text-right text-sm font-bold tabular-nums">{rs(splitMilestonesSafe(d.fee, d.milestones)[i] ?? 0)}</span>
              <Rm label="Remove milestone" onClick={() => set("milestones", d.milestones.filter((_, j) => j !== i))} />
            </div>
          ))}
          <Add onClick={() => set("milestones", [...d.milestones, { label: "", percent: 0 }])}>Add milestone</Add>
        </section>
      )}

      {T === "nda" && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">NDA details</h3>
          <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
            <Field label="Purpose"><textarea className={input} rows={2} value={d.purpose} maxLength={300} onChange={(e) => set("purpose", e.target.value)} /></Field>
            <Field label="Years"><input className={input} inputMode="numeric" value={d.years} onChange={(e) => set("years", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
          </div>
        </section>
      )}

      {T === "handover" && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Handover</h3>
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <Field label="Delivered on"><input className={input} type="date" value={d.deliveredOn} onChange={(e) => set("deliveredOn", e.target.value)} /></Field>
            <Field label="Free support (days)"><input className={input} inputMode="numeric" value={d.supportDays} onChange={(e) => set("supportDays", Number(e.target.value.replace(/\D/g, "")) || 0)} /></Field>
          </div>
          {(["deliverables", "handedOver"] as const).map((k) => (
            <div key={k} className="mb-3">
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">{k === "deliverables" ? "Deliverables" : "Assets & access handed over"}</h4>
              {d[k].map((t, i) => (
                <div key={i} className="mb-2 grid grid-cols-[1fr_auto] gap-2">
                  <input className={small} value={t} maxLength={200} onChange={(e) => set(k, d[k].map((x, j) => (j === i ? e.target.value : x)))} />
                  <Rm label="Remove" onClick={() => set(k, d[k].filter((_, j) => j !== i))} />
                </div>
              ))}
              <Add onClick={() => set(k, [...d[k], ""])}>Add</Add>
            </div>
          ))}
          <Field label="Notes"><textarea className={input} rows={2} value={d.notes} maxLength={400} onChange={(e) => set("notes", e.target.value)} /></Field>
        </section>
      )}

      {(T === "agreement" || T === "nda" || T === "proposal" || T === "brief" || T === "amc" || policy) && (
        <section className={card}>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">{policy ? "Page sections" : T === "brief" ? "Questions (each point = one question)" : T === "proposal" ? "Proposal sections" : "Clauses"}</h3>
          <p className="mb-3 text-xs text-slate-500">Tokens like {"{{business}}"}, {"{{email}}"}, {"{{years}}"} are filled in automatically. These are standard templates — have a lawyer review them once.</p>
          {d.groups.map((g, gi) => (
            <div key={gi} className="mb-4 rounded-2xl border border-slate-200 bg-white/60 p-3">
              <div className="mb-2 flex gap-2">
                <input className={`${small} font-bold`} value={g.heading} maxLength={80} onChange={(e) => set("groups", d.groups.map((x, j) => (j === gi ? { ...x, heading: e.target.value } : x)))} />
                <Rm label="Remove section" onClick={() => set("groups", d.groups.filter((_, j) => j !== gi))} />
              </div>
              {g.points.map((t, pi) => (
                <div key={pi} className="mb-2 grid grid-cols-[1fr_auto] gap-2">
                  <textarea className={small} rows={3} value={t} maxLength={900} onChange={(e) => set("groups", d.groups.map((x, j) => (j === gi ? { ...x, points: x.points.map((v, k) => (k === pi ? e.target.value : v)) } : x)))} />
                  <Rm label="Remove point" onClick={() => set("groups", d.groups.map((x, j) => (j === gi ? { ...x, points: x.points.filter((_, k) => k !== pi) } : x)))} />
                </div>
              ))}
              <Add onClick={() => set("groups", d.groups.map((x, j) => (j === gi ? { ...x, points: [...x.points, ""] } : x)))}>Add point</Add>
            </div>
          ))}
          <Add onClick={() => set("groups", [...d.groups, { heading: "", points: [""] }])}>Add section</Add>
        </section>
      )}

      {!policy && (
        <label className="flex items-center gap-2 px-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={d.signed} onChange={(e) => set("signed", e.target.checked)} /> Print my signature on the PDF
        </label>
      )}

      <div className="sticky bottom-3 z-10 rounded-3xl border border-white/60 bg-white/90 p-3 shadow-xl backdrop-blur-xl">
        {problems.length > 0 && <p className="mb-2 px-1 text-sm font-medium text-rose-600">{problems[0]}</p>}
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={download} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download PDF</button>
          <button disabled={busy} onClick={whatsapp} className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-60"><SiWhatsapp className="h-4 w-4" />WhatsApp</button>
          <button onClick={makeLink} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><Link2 className="h-4 w-4" />Client link</button>
          <button onClick={save} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><Save className="h-4 w-4" />Save</button>
        </div>
      </div>

      {share && (
        <section className={`${card} text-center`}>
          <h3 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Client link &amp; QR</h3>
          <p className="mb-3 text-sm text-slate-600">The client scans this QR (or opens the link) and sees the {DOC_LABEL[d.type].toLowerCase()} online. No paper needed.</p>
          {share.qr ? <img src={share.qr} alt="QR code that opens the document online" className="mx-auto h-56 w-56 rounded-2xl border border-slate-200 bg-white p-2" /> : <p className="mb-3 text-sm font-medium text-amber-700">This document is too long for a scannable QR. Send the link instead.</p>}
          <input readOnly value={share.url} onFocus={(e) => e.currentTarget.select()} className={`${small} mt-3 text-xs`} aria-label="Client link" />
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button onClick={() => { void navigator.clipboard?.writeText(share.url); toast.success("Link copied."); }} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700">Copy link</button>
            {share.qr && <a href={share.qr} download={`${d.number || d.type}-qr.png`} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700">Download QR</a>}
            <a href={`https://wa.me/${d.clientPhone ? `91${d.clientPhone}` : ""}?text=${encodeURIComponent(`Hello${d.clientName ? ` ${d.clientName}` : ""}, here is your ${DOC_LABEL[d.type].toLowerCase()}${d.number ? ` ${d.number}` : ""}: ${share.url}`)}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Send on WhatsApp</a>
          </div>
        </section>
      )}

      {history.length > 0 && (
        <section className={card}>
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Saved in this browser</h3>
          <ul className="divide-y divide-slate-100">
            {history.map((h) => (
              <li key={idOf(h)} className="flex items-center justify-between gap-3 py-2.5">
                <button className="min-w-0 text-left" onClick={() => { setD(h); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  <span className="block truncate text-sm font-bold text-slate-900">{DOC_LABEL[h.type]}{h.number ? ` · ${h.number}` : ""} · {isPolicy(h.type) ? h.business || "—" : h.clientName || h.clientCompany || "No client"}</span>
                  <span className="block truncate text-xs text-slate-500">{h.date}</span>
                </button>
                <Rm label={`Delete ${h.number || h.type}`} onClick={() => { const n = history.filter((x) => idOf(x) !== idOf(h)); setHistory(n); persist(n); pushToServer("os-doc", { op: "delete", id: idOf(h) }); }} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
