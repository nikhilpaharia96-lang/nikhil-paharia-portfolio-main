import { useEffect, useMemo, useState } from "react";
import { Download, MessageCircle } from "lucide-react";
import { decodeDoc } from "../../shared/docLink";
import { DOC_LABEL, toSpec, type Doc, type DocType } from "../../shared/documents";
import { OWNER } from "../../shared/quotation";
import type { Block } from "../../shared/docSpec";

/**
 * Private client view of any document, opened from /d#<token> (see shared/docLink.ts). Everything is decoded in the browser from the
 * URL fragment and rendered as plain text, so nothing is stored or sent anywhere. Excluded from analytics and visitor tracking.
 */

const WA = "919395722454";
/** What the client can confirm on WhatsApp, per document type (documents that need agreement or payment). */
const CONFIRM: Partial<Record<DocType, { label: string; text: (d: Doc) => string }>> = {
  proposal: { label: "Approve on WhatsApp", text: (d) => `I approve proposal ${d.number}${d.projectTitle ? ` for "${d.projectTitle}"` : ""}. Please share the formal quotation.` },
  invoice: { label: "I've paid — share reference", text: (d) => `I have paid invoice ${d.number}. Payment reference: ` },
  change: { label: "Approve on WhatsApp", text: (d) => `I approve change request ${d.number}, including the extra cost and timeline impact.` },
  amc: { label: "Accept on WhatsApp", text: (d) => `I accept maintenance agreement ${d.number}.` },
  agreement: { label: "Accept on WhatsApp", text: (d) => `I accept service agreement ${d.number}${d.projectTitle ? ` for "${d.projectTitle}"` : ""}.` },
  nda: { label: "Accept on WhatsApp", text: (d) => `I accept the NDA ${d.number}.` },
  handover: { label: "Confirm acceptance", text: (d) => `I confirm receipt and acceptance of the deliverables in handover certificate ${d.number}.` },
};

function BlockView({ b }: { b: Block }) {
  const th = "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-white";
  if (b.t === "h") return <h2 className="pt-3 text-base font-black text-slate-900">{b.text}</h2>;
  if (b.t === "p") return <p className={`whitespace-pre-line text-sm ${b.muted ? "text-slate-500" : "text-slate-700"}`}>{b.text}</p>;
  if (b.t === "bullets") return <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">{b.items.map((i, k) => <li key={k}>{i}</li>)}</ul>;
  if (b.t === "table") {
    const [head, ...rows] = b.rows;
    return (
      <div className="overflow-x-auto"><table className="w-full overflow-hidden rounded-xl text-left">
        <thead className="bg-slate-900"><tr>{head.map((c, i) => <th key={i} className={`${th} ${b.cols[i]?.right ? "text-right" : ""}`}>{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, ri) => {
          const total = b.total && ri === rows.length - 1;
          return <tr key={ri} className={total ? "bg-blue-600 text-white" : ri % 2 ? "bg-blue-50/60" : ""}>{r.map((c, ci) => <td key={ci} className={`px-3 py-2 align-top text-sm ${b.cols[ci]?.right ? "text-right" : ""} ${total ? "font-bold" : b.cols[ci]?.bold ? "font-bold text-slate-900" : "text-slate-800"}`}>{c}</td>)}</tr>;
        })}</tbody>
      </table></div>
    );
  }
  if (b.t === "groups") {
    return (
      <div className="space-y-1">{b.groups.map((g, gi) => (
        <details key={gi} className="border-t border-slate-100 py-2" open={b.lines || b.groups.length <= 3}>
          <summary className="cursor-pointer text-sm font-bold text-blue-700">{b.prefix ? `${b.prefix}${gi + 1}` : `${gi + 1}.`} {g.heading}</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{g.points.map((p, k) => <li key={k}>{p}</li>)}</ul>
        </details>
      ))}</div>
    );
  }
  // qr block = UPI pay link on invoices; only a upi://pay link is ever turned into a button
  if (b.t === "qr" && b.value.startsWith("upi://pay?")) {
    return <a href={b.value} className="inline-flex items-center rounded-full bg-blue-600 px-5 py-3 text-sm font-bold text-white">Pay with a UPI app</a>;
  }
  return null;
}

export default function DocumentView() {
  const [state, setState] = useState<"loading" | "bad" | Doc>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = "Document";
    const meta = document.createElement("meta"); meta.name = "robots"; meta.content = "noindex,nofollow"; document.head.appendChild(meta);
    let live = true;
    const read = () => decodeDoc(window.location.hash.slice(1)).then((d) => live && setState(d ?? "bad"));
    void read();
    window.addEventListener("hashchange", read);
    return () => { live = false; window.removeEventListener("hashchange", read); meta.remove(); };
  }, []);

  const spec = useMemo(() => (typeof state === "object" ? toSpec(state) : null), [state]);

  if (state === "loading") return <main className="grid min-h-screen place-items-center text-slate-500">Loading document…</main>;
  if (state === "bad" || !spec) {
    return (
      <main className="grid min-h-screen place-items-center px-6 text-center">
        <div className="max-w-sm">
          <h1 className="text-xl font-black text-slate-900">This document link isn't valid</h1>
          <p className="mt-2 text-sm text-slate-600">The link may be incomplete or damaged. Please ask {OWNER.name} to send it again.</p>
          <a className="mt-5 inline-flex rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white" href={`https://wa.me/${WA}`} rel="noopener">WhatsApp {OWNER.name}</a>
        </div>
      </main>
    );
  }

  const d = state;
  const confirm = CONFIRM[d.type];
  const wa = (t: string) => `https://wa.me/${WA}?text=${encodeURIComponent(t)}`;
  const download = async () => {
    setBusy(true);
    try {
      const { buildDocPdf } = await import("@/lib/docPdf");
      const bytes = await buildDocPdf(spec, "/signature.png", window.location.href);
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" })); a.download = `${d.number || d.type}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } finally { setBusy(false); }
  };

  return (
    <main className="min-h-screen bg-slate-50 pb-28">
      <header className="bg-slate-900 px-5 pb-8 pt-10 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="text-xs font-bold uppercase tracking-widest text-blue-300">{DOC_LABEL[d.type]}{d.number ? ` · ${d.number}` : ""}</p>
          <h1 className="mt-1 text-2xl font-black sm:text-3xl">{spec.title}</h1>
          {spec.subtitle && <p className="mt-1 text-sm text-slate-300">{spec.subtitle}</p>}
        </div>
      </header>
      <div className="mx-auto -mt-4 max-w-3xl space-y-4 px-4">
        <section className="rounded-2xl bg-white p-5 shadow-sm">
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {spec.meta.flatMap((r) => [[r[0], r[1]], [r[2], r[3]]] as [string, string][]).filter(([k, v]) => k && v).map(([k, v], i) => (
              <div key={i}><dt className="text-xs font-bold uppercase tracking-wider text-slate-500">{k}</dt><dd className="whitespace-pre-line text-sm text-slate-800">{v}</dd></div>
            ))}
          </dl>
        </section>
        <section className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
          {spec.blocks.map((b, i) => <BlockView key={i} b={b} />)}
        </section>
      </div>
      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white/95 p-3 backdrop-blur">
        <div className="mx-auto flex max-w-3xl flex-wrap gap-2">
          {confirm && <a href={wa(confirm.text(d))} rel="noopener" className="inline-flex flex-1 items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white">{confirm.label}</a>}
          <a href={wa(`Hello ${OWNER.name}, I have a question about ${DOC_LABEL[d.type].toLowerCase()}${d.number ? ` ${d.number}` : ""}.`)} rel="noopener" className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700"><MessageCircle className="h-4 w-4" />Ask a question</a>
          <button onClick={download} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-60"><Download className="h-4 w-4" />PDF</button>
        </div>
      </div>
    </main>
  );
}
