import { useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { getIntelState, setIntelConsent, subscribeIntel } from "@/lib/intel";
import { saveMyProfile } from "@/lib/intel/rights";
import { BUDGETS, BUILDS, INTEREST_CATEGORIES, ROLES, STARTS } from "../../shared/intel";
import { INTEREST_LABELS } from "../../shared/intelScoring";

/**
 * Optional "tell me what you need" questionnaire. Nothing is required: every field can stay empty, the dialog can be
 * closed at any time, and nothing is stored unless the visitor has allowed "Personalization". What is saved is shown
 * to the admin as "what the visitor said" — never as a verified fact. Opened by the footer link (event np:profile).
 */
const label = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const BUDGET_LABEL: Record<string, string> = { under_5k: "Under ₹5,000", "5k_10k": "₹5,000–₹10,000", "10k_25k": "₹10,000–₹25,000", "25k_50k": "₹25,000–₹50,000", "50k_plus": "₹50,000+" };
const START_LABEL: Record<string, string> = { immediately: "Immediately", within_7_days: "Within 7 days", within_30_days: "Within 30 days", within_3_months: "Within 3 months", just_exploring: "Just exploring" };
const field = "mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800";

export default function ProfileQuestionnaire() {
  const state = useSyncExternalStore(subscribeIntel, getIntelState, getIntelState);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Record<string, any>>({ services: [] });
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    const show = () => { setStatus("idle"); setError(""); setOpen(true); };
    window.addEventListener("np:profile", show);
    return () => window.removeEventListener("np:profile", show);
  }, []);
  if (!open || !state.eligible) return null;

  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));
  const toggle = (c: string) => set("services", f.services.includes(c) ? f.services.filter((x: string) => x !== c) : [...f.services, c]);
  const submit = async () => {
    setStatus("saving");
    const r = await saveMyProfile(Object.fromEntries(Object.entries(f).filter(([, v]) => (Array.isArray(v) ? v.length : v))));
    if (r.ok) setStatus("saved"); else { setStatus("error"); setError(r.error); }
  };

  return (
    <div className="fixed inset-0 z-[310] flex items-end justify-center bg-black/40 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Tell me what you need (optional)">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="text-lg font-extrabold text-slate-900">Tell me what you need</h2><p className="mt-1 text-xs text-slate-500">Completely optional — skip anything you like. Your answers are kept as what you said, only to help me reply usefully. I never contact you unless you ask.</p></div>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="rounded-full p-1 text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>

        {!state.personalization ? (
          <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-slate-700">
            <p>To save answers, please allow <b>Personalization</b>. Your other choices stay as they are.</p>
            <button type="button" onClick={() => setIntelConsent({ analytics: state.analytics, personalization: true, location: state.location, src: "center" })} className="mt-2 rounded-full bg-[#1f4fd8] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white">Allow personalization</button>
          </div>
        ) : status === "saved" ? (
          <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Thank you — saved. You can change or delete this any time from the Privacy page.</p>
        ) : (
          <div className="mt-4 space-y-4 text-sm">
            <label className="block font-semibold text-slate-700">What describes you best?
              <select className={field} value={f.role ?? ""} onChange={(e) => set("role", e.target.value)}><option value="">Prefer not to say</option>{ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select></label>
            <fieldset><legend className="font-semibold text-slate-700">Which services interest you? (any number)</legend>
              <div className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">{INTEREST_CATEGORIES.map((c) => <label key={c} className="flex items-center gap-2 text-xs"><input type="checkbox" checked={f.services.includes(c)} onChange={() => toggle(c)} />{INTEREST_LABELS[c]}</label>)}</div></fieldset>
            <label className="block font-semibold text-slate-700">What are you planning to build?
              <select className={field} value={f.build ?? ""} onChange={(e) => set("build", e.target.value)}><option value="">Not sure yet</option>{BUILDS.map((b) => <option key={b} value={b}>{label(b)}</option>)}</select></label>
            <label className="block font-semibold text-slate-700">Estimated budget
              <select className={field} value={f.budget ?? ""} onChange={(e) => set("budget", e.target.value)}><option value="">Prefer not to say</option>{BUDGETS.map((b) => <option key={b} value={b}>{BUDGET_LABEL[b]}</option>)}</select></label>
            <label className="block font-semibold text-slate-700">When do you plan to start?
              <select className={field} value={f.start ?? ""} onChange={(e) => set("start", e.target.value)}><option value="">Prefer not to say</option>{STARTS.map((b) => <option key={b} value={b}>{START_LABEL[b]}</option>)}</select></label>
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-600">If you'd like a reply — all optional</p>
              <input className={field} placeholder="Name" maxLength={80} autoComplete="name" value={f.name ?? ""} onChange={(e) => set("name", e.target.value)} />
              <input className={field} placeholder="Email" type="email" maxLength={120} autoComplete="email" value={f.email ?? ""} onChange={(e) => set("email", e.target.value)} />
              <input className={field} placeholder="WhatsApp number" inputMode="tel" maxLength={20} autoComplete="tel" value={f.whatsapp ?? ""} onChange={(e) => set("whatsapp", e.target.value)} />
              <p className="mt-2 text-[11px] text-slate-500">Please don't share these if you are under 18. Never enter passwords or payment details here.</p>
            </div>
            {status === "error" && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={status === "saving"} onClick={submit} className="rounded-full bg-[#1f4fd8] px-5 py-2 text-xs font-bold uppercase tracking-wider text-white disabled:opacity-50">{status === "saving" ? "Saving…" : "Save"}</button>
              <button type="button" onClick={() => setOpen(false)} className="rounded-full border border-slate-300 px-5 py-2 text-xs font-bold uppercase tracking-wider text-slate-600">Skip</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
