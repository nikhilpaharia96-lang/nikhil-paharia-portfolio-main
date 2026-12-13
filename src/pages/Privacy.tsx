import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "wouter";
import { setConsent as setClarityConsent } from "@/lib/analytics";
import { eraseIntelData, getIntelState, subscribeIntel } from "@/lib/intel";
import { fetchMyData, hasVisitorId, sendPrivacyRequest } from "@/lib/intel/rights";
import { INTEL_POLICY_VERSION } from "../../shared/intel";

const EMAIL = "nikhilpaharia96@gmail.com";
const box = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-5";
const btn = "rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40";
const primary = `${btn} bg-[#1266F1] text-white hover:bg-[#0F58D6] disabled:opacity-50`;
const ghost = `${btn} border border-slate-300 text-slate-700 hover:bg-slate-100`;
const input = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

const H = ({ children }: { children: ReactNode }) => <h2 className="mt-8 text-xl font-extrabold text-slate-900">{children}</h2>;

function YourData() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [data, setData] = useState<unknown>(null);

  const view = async () => {
    setBusy(true); setMsg(null);
    const r = await fetchMyData();
    setBusy(false);
    if (r.ok) setData(r.data); else { setData(null); setMsg({ ok: false, text: r.error }); }
  };
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = "my-data.json"; a.click(); URL.revokeObjectURL(a.href);
  };
  const remove = async () => {
    if (!window.confirm("Delete everything stored about this browser and withdraw all your choices? This cannot be undone.")) return;
    setBusy(true);
    setClarityConsent("denied");
    await eraseIntelData();
    setBusy(false); setData(null);
    setMsg({ ok: true, text: "Done. Your data was deleted and tracking is off. A tiny record that a deletion happened (with no personal details) is kept as proof." });
  };

  return (
    <div className={box}>
      <h3 className="font-bold text-slate-900">On this browser</h3>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={view} className={primary}>{busy ? "Working…" : "Show my data"}</button>
        {data !== null && <button type="button" onClick={download} className={ghost}>Download (JSON)</button>}
        <button type="button" disabled={busy} onClick={() => window.dispatchEvent(new Event("np:profile"))} className={ghost}>Add or correct my answers</button>
        <button type="button" disabled={busy} onClick={remove} className={`${btn} border border-red-300 text-red-600 hover:bg-red-50`}>Delete my data</button>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-3 text-sm ${msg.ok ? "text-emerald-700" : "text-slate-600"}`}>{msg.text}</p>}
      {data !== null && <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-700">{JSON.stringify(data, null, 2)}</pre>}
    </div>
  );
}

function RequestForm() {
  const [f, setF] = useState({ kind: "deletion", email: "", whatsapp: "", message: "" });
  const [st, setSt] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [err, setErr] = useState("");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setSt("sending");
    const r = await sendPrivacyRequest({ kind: f.kind as "access", email: f.email || undefined, whatsapp: f.whatsapp || undefined, message: f.message || undefined });
    if (r.ok) setSt("sent"); else { setSt("error"); setErr(r.error); }
  };
  if (st === "sent") return <p role="status" className={`${box} text-sm text-emerald-800`}>Request received. I will verify it's you (usually by replying to the contact you gave) and respond within 30 days.</p>;
  return (
    <form onSubmit={submit} className={`${box} space-y-3 text-sm`}>
      <p className="text-slate-600">Cleared your browser data or using another device? Send a request and I'll find and handle any records linked to the contact details you shared with me.</p>
      <label className="block font-semibold text-slate-700">I want to
        <select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="access">See what you hold about me</option><option value="correction">Correct what you hold about me</option><option value="deletion">Delete what you hold about me</option></select></label>
      <label className="block font-semibold text-slate-700">Email<input className={input} type="email" maxLength={120} autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <label className="block font-semibold text-slate-700">…or WhatsApp number<input className={input} inputMode="tel" maxLength={20} autoComplete="tel" value={f.whatsapp} onChange={(e) => setF({ ...f, whatsapp: e.target.value })} /></label>
      <label className="block font-semibold text-slate-700">Details (optional)<textarea className={input} rows={3} maxLength={500} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></label>
      {st === "error" && <p role="alert" className="text-red-600">{err}</p>}
      <button disabled={st === "sending"} className={primary}>{st === "sending" ? "Sending…" : "Send request"}</button>
    </form>
  );
}

export default function Privacy() {
  const state = useSyncExternalStore(subscribeIntel, getIntelState, getIntelState);
  useEffect(() => {
    const prev = document.title;
    document.title = "Privacy policy & your data choices — Nikhil Paharia";
    return () => { document.title = prev; };
  }, []);
  const yn = (b: boolean) => (b ? "On" : "Off");

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-700">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="text-sm font-semibold text-[#1266F1]">← Back to the portfolio</Link>
        <h1 className="mt-3 text-3xl font-extrabold text-slate-900">Privacy policy & your data choices</h1>
        <p className="mt-1 text-xs text-slate-500">Version {INTEL_POLICY_VERSION}. Written to follow India's Digital Personal Data Protection Act, 2023.</p>

        <section className={`${box} mt-6`} aria-label="Your current choices">
          <h2 className="font-bold text-slate-900">Your current choices</h2>
          {!state.eligible ? (
            <p className="mt-2 text-sm">Analytics are switched off for you (your browser sends a Do-Not-Track / Global Privacy Control signal, or this is not the live site). Nothing optional is collected.</p>
          ) : (
            <>
              <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                <li>Essential: <b>Always on</b> (collects no analytics)</li>
                <li>Analytics: <b>{yn(state.analytics)}</b></li>
                <li>Personalization: <b>{yn(state.personalization)}</b></li>
                <li>Approximate location: <b>{yn(state.location)}</b></li>
              </ul>
              <button type="button" onClick={() => window.dispatchEvent(new Event("np:privacy-choices"))} className={`${primary} mt-3`}>Change or withdraw my choices</button>
            </>
          )}
        </section>

        <H>What I collect, and why</H>
        <p className="mt-2 text-sm">Nothing optional is collected until you say yes. The site works fully without it. Everything below is kept in three separate groups:</p>
        <div className="mt-3 space-y-3 text-sm">
          <div className={box}><b>1. Observed automatically (only with “Analytics”)</b><p className="mt-1">Pages you view, buttons you click (services, projects, pricing, contact options, booking), how far you scroll, how long you stay, your device type, operating system, browser, screen size, language, timezone, the website you came from and campaign tags (UTM) in the link, and your <b>approximate country</b> worked out from your IP address. <b>State and city</b> are added only if you also allow “Approximate location”. A random ID stored on your device links your visits together.<br /><b>Why:</b> to improve the site and understand which services visitors explore.<br /><b>Never collected:</b> your IP address or browser identification text are not stored; no GPS, camera, microphone, contacts, messages or photos; nothing you type into forms; no passwords or payment details; no fingerprinting.</p></div>
          <div className={box}><b>2. Provided by you (only with “Personalization”)</b><p className="mt-1">If you choose to fill in the optional “Tell me what you need” form: who you are, services you like, what you plan to build, budget range, start time, and optionally your name, email and WhatsApp number. It is stored as <i>what you said</i>, not verified.<br /><b>Why:</b> so I can reply usefully if you get in touch. I never message you unless you ask me to.</p></div>
          <div className={box}><b>3. Estimates made by me</b><p className="mt-1">From your activity I calculate guesses such as “most interest in Website Development” or “possibly comparing prices”, and an internal lead score. These are <b>behavioural estimates, not facts</b>, are never stored as facts about you and I never infer sensitive things such as age, income, identity, religion or health.</p></div>
        </div>

        <H>Who handles the data</H>
        <p className="mt-2 text-sm">Hosting and approximate location from request headers: Vercel. Storage: Upstash (database). If you accept analytics, Microsoft Clarity (anonymous session recordings and heatmaps) also runs. Enquiries, bookings and payments you make are handled separately by the forms and payment providers you use, under their own terms. I do not sell your data or share it for advertising.</p>

        <H>How long I keep it</H>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li><b>Activity (group 1):</b> 90 days after your last visit, then it is deleted automatically.</li>
          <li><b>Your answers (group 2) and my follow-up notes:</b> up to 365 days, or until you withdraw or delete.</li>
          <li><b>Proof of your consent choices:</b> up to 400 days (it contains no personal details beyond the random ID).</li>
          <li><b>Privacy requests:</b> contact details are removed as soon as the request is handled.</li>
          <li>Totals such as “50 visits this week” contain no personal data and are kept for up to 100 days.</li>
        </ul>

        <H>Your rights</H>
        <p className="mt-2 text-sm">You can at any time: withdraw consent (everything it covered is deleted straight away), see your data, correct it, delete it, and complain. Withdrawing is as easy as agreeing — use “Privacy choices” in the footer or the button above.</p>
        <div className="mt-3 space-y-3"><YourData />{!hasVisitorId() && <p className="text-xs text-slate-500">This browser holds no visitor ID, so the buttons above may find nothing. Use the request form below instead.</p>}<RequestForm /></div>

        <H>Children</H>
        <p className="mt-2 text-sm">This site is for businesses and professionals and is not aimed at anyone under 18. If you are under 18, please do not fill in the optional form; ask a parent or guardian.</p>

        <H>Contact and grievances</H>
        <p className="mt-2 text-sm">Nikhil Paharia — <a className="font-semibold text-[#1266F1] underline" href={`mailto:${EMAIL}`}>{EMAIL}</a>. I reply to privacy requests within 30 days. If you are not satisfied you may complain to the Data Protection Board of India once it is operational.</p>
        <p className="mt-6 text-xs text-slate-400">This policy may change; the version above changes with it, and you will be asked for your choices again if what I collect changes.</p>
      </div>
    </main>
  );
}
