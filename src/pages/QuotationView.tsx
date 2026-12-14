import { useEffect, useState } from "react";
import { Download, MessageCircle } from "lucide-react";
import { decodeQuotation } from "../../shared/quotationLink";
import { OWNER, addDaysISO, longDate, splitMilestones, sumItems, type Quotation } from "../../shared/quotation";

/**
 * Private client view of a quotation, opened from a link like /q#<token> (see shared/quotationLink.ts).
 * The data never leaves the browser: it is decoded from the URL fragment. This route is excluded from analytics and visitor tracking.
 */

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const WA = "919395722454";

export default function QuotationView() {
  const [state, setState] = useState<"loading" | "bad" | Quotation>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Quotation";
    const meta = document.createElement("meta"); meta.name = "robots"; meta.content = "noindex,nofollow"; document.head.appendChild(meta);
    let live = true;
    const read = () => decodeQuotation(window.location.hash.slice(1)).then((q) => live && setState(q ?? "bad"));
    void read();
    window.addEventListener("hashchange", read);
    return () => { live = false; window.removeEventListener("hashchange", read); meta.remove(); };
  }, []);

  if (state === "loading") return <main className="grid min-h-screen place-items-center text-slate-500">Loading quotation…</main>;
  if (state === "bad") {
    return (
      <main className="grid min-h-screen place-items-center px-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-xl font-black text-slate-900">This quotation link isn't valid</h1>
          <p className="mt-2 text-sm text-slate-600">The link may be incomplete or damaged. Please ask {OWNER.name} to send it again.</p>
          <a className="mt-5 inline-flex rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white" href={`https://wa.me/${WA}`} rel="noopener">WhatsApp {OWNER.name}</a>
        </div>
      </main>
    );
  }

  const q = state;
  const total = sumItems(q.items), monthly = sumItems(q.recurring);
  const pays = splitMilestones(total, q.milestones);
  const validUntil = addDaysISO(q.date, q.validDays);
  const expired = new Date().toISOString().slice(0, 10) > validUntil;
  const client = [q.clientName, q.clientCompany].filter(Boolean).join(", ");
  const msg = (t: string) => `https://wa.me/${WA}?text=${encodeURIComponent(t)}`;
  const acceptText = `Hello ${OWNER.name}, I${client ? ` (${client})` : ""} accept quotation ${q.number} for "${q.title}" (total ${rs(total)}). Please share the next steps.`;
  const askText = `Hello ${OWNER.name}, I have a question about quotation ${q.number} ("${q.title}").`;

  const download = async () => {
    setBusy(true);
    try {
      const { buildQuotationPdf } = await import("@/lib/quotationPdf");
      const bytes = await buildQuotationPdf(q, "/signature.png", window.location.href);
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" })); a.download = `${q.number}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } finally { setBusy(false); }
  };

  const th = "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-white";
  const td = "px-3 py-2 align-top text-sm text-slate-800";
  return (
    <main className="min-h-screen bg-slate-50 pb-28">
      <header className="bg-slate-900 px-5 pb-8 pt-10 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-widest text-blue-300">Quotation · {q.number}</p>
          <h1 className="mt-1 text-2xl font-black sm:text-3xl">{q.title}</h1>
          {q.subtitle && <p className="mt-1 text-sm text-slate-300">{q.subtitle}</p>}
          <p className="mt-4 text-sm text-slate-300">Prepared by {OWNER.name} · {longDate(q.date)} · valid until {longDate(validUntil)}</p>
          {client && <p className="text-sm text-slate-300">Prepared for {client}</p>}
        </div>
      </header>

      <div className="mx-auto -mt-4 max-w-3xl space-y-4 px-4">
        {expired && <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">This quotation expired on {longDate(validUntil)}. Please message {OWNER.name} to confirm current prices.</p>}

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Total project cost</p>
          <p className="text-3xl font-black text-slate-900">{rs(total)}</p>
          {monthly > 0 && <p className="mt-1 text-sm text-slate-600">plus {rs(monthly)} per month for the monthly services below</p>}
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-black text-slate-900">Scope of work</h2>
          {q.intro && <p className="mb-3 text-sm text-slate-700">{q.intro}</p>}
          <dl className="space-y-3">{q.modules.map((m, i) => <div key={i}><dt className="text-sm font-bold text-slate-900">{m.name}</dt><dd className="text-sm text-slate-600">{m.details}</dd></div>)}</dl>
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-black text-slate-900">Pricing</h2>
          <div className="overflow-x-auto"><table className="w-full overflow-hidden rounded-xl text-left">
            <thead className="bg-slate-900"><tr><th className={th}>Item</th><th className={`${th} text-right`}>Amount</th></tr></thead>
            <tbody>{q.items.map((i, k) => <tr key={k} className={k % 2 ? "bg-blue-50/60" : ""}><td className={td}><b>{i.item}</b><br /><span className="text-slate-500">{i.basis}</span></td><td className={`${td} text-right`}>{rs(i.amount)}</td></tr>)}
              <tr className="bg-blue-600 text-white"><td className="px-3 py-2 text-sm font-bold">Total</td><td className="px-3 py-2 text-right text-sm font-bold">{rs(total)}</td></tr></tbody>
          </table></div>
          {q.recurring.length > 0 && (
            <div className="mt-4 overflow-x-auto"><p className="mb-2 text-sm font-bold text-slate-900">Monthly services</p><table className="w-full overflow-hidden rounded-xl text-left">
              <tbody>{q.recurring.map((i, k) => <tr key={k} className={k % 2 ? "bg-blue-50/60" : ""}><td className={td}><b>{i.item}</b><br /><span className="text-slate-500">{i.basis}</span></td><td className={`${td} text-right`}>{rs(i.amount)}/mo</td></tr>)}
                <tr className="bg-blue-600 text-white"><td className="px-3 py-2 text-sm font-bold">Monthly total</td><td className="px-3 py-2 text-right text-sm font-bold">{rs(monthly)}/mo</td></tr></tbody>
            </table></div>
          )}
          {q.commercialNote && <p className="mt-3 text-xs text-slate-500">{q.commercialNote}</p>}
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-black text-slate-900">Payment schedule</h2>
          <ul className="divide-y divide-slate-100">{pays.map((p, i) => <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="text-slate-700">{p.label} <span className="text-slate-400">({p.percent}%)</span></span><b className="text-slate-900">{rs(p.amount)}</b></li>)}</ul>
        </section>

        {q.timeline.length > 0 && (
          <section className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-base font-black text-slate-900">Timeline</h2>
            <ul className="divide-y divide-slate-100">{q.timeline.map((t, i) => <li key={i} className="flex justify-between gap-3 py-2 text-sm"><span className="text-slate-700">{t.phase}</span><b className="shrink-0 text-slate-900">{t.duration}</b></li>)}</ul>
            {q.timelineNote && <p className="mt-2 text-xs text-slate-500">{q.timelineNote}</p>}
          </section>
        )}

        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <h2 className="mb-3 text-base font-black text-slate-900">Terms and conditions</h2>
          <p className="mb-2 text-sm text-slate-700">Prices are valid for {q.validDays} days from the date of this quotation (until {longDate(validUntil)}).</p>
          {q.termGroups.map((g, i) => (
            <details key={i} className="border-t border-slate-100 py-2">
              <summary className="cursor-pointer text-sm font-bold text-blue-700">{g.heading}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{g.points.filter((p) => p.trim()).map((p, k) => <li key={k}>{p}</li>)}</ul>
            </details>
          ))}
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap gap-2">
          <a href={msg(acceptText)} rel="noopener" className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white">Accept on WhatsApp</a>
          <a href={msg(askText)} rel="noopener" className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><MessageCircle className="h-4 w-4" />Ask a question</a>
          <button onClick={download} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-60"><Download className="h-4 w-4" />PDF</button>
        </div>
      </div>
    </main>
  );
}
