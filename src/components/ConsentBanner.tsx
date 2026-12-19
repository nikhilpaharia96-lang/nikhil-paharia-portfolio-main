import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { getIntelState, subscribeIntel } from "@/lib/intel";
import { applyPrivacyChoice } from "@/lib/intel/applyChoice";
import { isPrivatePath } from "@/lib/privatePath";

/**
 * Privacy choices PANEL. It never opens by itself — there is no pop-up and no bar. The first-time choice is an inline line in
 * the footer (FooterConsent); this panel opens only when the visitor asks for the details ("Privacy choices" in the footer).
 * First-party visitor analytics need an explicit opt-in worldwide (India's DPDP Act).
 *  - Nothing optional is pre-ticked. "Accept all" and "Reject optional" have equal prominence.
 *  - The choice is mirrored to the existing Microsoft Clarity consent (granted only if analytics is accepted), so Clarity's
 *    own consent gating is unchanged and a "no" now switches Clarity off as well.
 *  - Reopened from the footer's "Privacy choices" button: untick everything and save to withdraw.
 * The policy and the data access / correction / deletion tools live on /privacy.
 */
const btn = "px-4 py-2 text-xs font-semibold uppercase tracking-[0.08em] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40";

export default function ConsentBanner() {
  const [path] = useLocation();
  const state = useSyncExternalStore(subscribeIntel, getIntelState, getIntelState);
  const [reopened, setReopened] = useState(false);
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ analytics: false, personalization: false, location: false });

  useEffect(() => {
    const open = () => {
      const s = getIntelState();
      setForm({ analytics: s.analytics, personalization: s.personalization, location: s.location });
      setCustom(true);
      setReopened(true);
    };
    window.addEventListener("np:privacy-choices", open);
    return () => window.removeEventListener("np:privacy-choices", open);
  }, []);

  // No automatic pop-up on first visit: it only opens when the visitor asks for it (footer "Privacy choices").
  const visible = state.eligible && !isPrivatePath(path) && reopened;
  if (!visible) return null;

  const apply = async (c: { analytics: boolean; personalization: boolean; location: boolean }) => {
    setBusy(true);
    await applyPrivacyChoice(c);
    setBusy(false);
    setReopened(false);
    setCustom(false);
  };

  const row = (key: "analytics" | "personalization" | "location", title: string, text: string) => (
    <label className="flex cursor-pointer items-start gap-2 text-xs">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 shrink-0"
        checked={form[key]}
        disabled={key === "location" && !form.analytics}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.checked }))}
      />
      <span><strong className="font-semibold text-slate-800">{title}.</strong> {text}</span>
    </label>
  );

  return (
    <div
      role="dialog"
      aria-label="Privacy choices"
      className="fixed bottom-4 left-4 right-4 z-[300] max-h-[85vh] overflow-y-auto border border-white/80 bg-white/95 p-4 text-slate-700 shadow-[0_10px_36px_rgba(30,100,200,0.18)] backdrop-blur sm:right-auto sm:max-w-sm"
    >
      <p className="text-xs leading-relaxed">
        <strong className="font-semibold text-slate-900">Your privacy choices.</strong> The site works without any of this. With your permission I
        use first-party analytics (pages viewed, clicks, device type, approximate country, time on site) to improve the site and see which
        services visitors explore. These are behavioural estimates, never used to contact you. No camera, microphone or GPS access; form
        fields and payments are never recorded. Change or withdraw any time from “Privacy choices” in the footer.{" "}
        <a href="/privacy" className="font-semibold text-[#1f4fd8] underline">Read the privacy policy</a>.
      </p>

      {custom && (
        <div className="mt-3 space-y-2.5">
          <label className="flex items-start gap-2 text-xs opacity-70">
            <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked disabled />
            <span><strong className="font-semibold text-slate-800">Essential.</strong> Needed for the site to work. Always on; collects no analytics.</span>
          </label>
          {row("analytics", "Analytics", "Pages, clicks, device, browser, approximate country, session length, via a random anonymous ID kept on this device.")}
          {row("personalization", "Personalization", "Lets me keep any optional answers you choose to share about what you need.")}
          {row("location", "Approximate location", "State and city estimated from your IP address (never GPS). Needs Analytics.")}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {custom ? (
          <button type="button" disabled={busy} onClick={() => apply(form)} className={`${btn} bg-[#1f4fd8] text-white hover:bg-[#1a43b8]`}>Save choices</button>
        ) : (
          <>
            <button type="button" disabled={busy} onClick={() => apply({ analytics: true, personalization: true, location: true })} className={`${btn} bg-[#1f4fd8] text-white hover:bg-[#1a43b8]`}>Accept all</button>
            <button type="button" disabled={busy} onClick={() => apply({ analytics: false, personalization: false, location: false })} className={`${btn} bg-[#1f4fd8] text-white hover:bg-[#1a43b8]`}>Reject optional</button>
            <button type="button" disabled={busy} onClick={() => setCustom(true)} className={`${btn} border border-slate-300 text-slate-600 hover:bg-slate-100`}>Customise</button>
          </>
        )}
        {reopened && <button type="button" onClick={() => { setReopened(false); setCustom(false); }} className={`${btn} border border-slate-300 text-slate-600 hover:bg-slate-100`}>Close</button>}
      </div>
    </div>
  );
}
