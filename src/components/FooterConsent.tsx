import { useState, useSyncExternalStore } from "react";
import { getIntelState, subscribeIntel } from "@/lib/intel";
import { applyPrivacyChoice } from "@/lib/intel/applyChoice";

/**
 * Privacy choice as a plain line inside the footer — part of the page, not a pop-up, bar or overlay: it never floats, never
 * covers anything and has no timer. It only appears until the visitor has chosen. Nothing is tracked until they press Accept.
 * (Details, per-purpose choices and withdrawal: the "Privacy choices" link next to it, and /privacy.)
 */
const b = "rounded-full px-3 py-1 text-[0.7rem] font-bold uppercase tracking-wider focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40";

export default function FooterConsent() {
  const state = useSyncExternalStore(subscribeIntel, getIntelState, getIntelState);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const choose = async (analytics: boolean) => {
    setBusy(true);
    await applyPrivacyChoice({ analytics, personalization: analytics, location: analytics });
    setBusy(false);
    setSaved(true);
  };

  if (saved) return <p role="status" className="text-[0.75rem] text-slate-600">Saved. You can change this any time with “Privacy choices”.</p>;
  if (!state.eligible || !state.needsDecision) return null;
  return (
    <div role="group" aria-label="Optional analytics" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-[0.75rem] text-slate-600">
      <span>Optional analytics to improve this site — nothing is tracked until you choose.</span>
      <span className="flex items-center gap-1.5">
        <button type="button" disabled={busy} onClick={() => choose(true)} className={`${b} bg-[#1f4fd8] text-white hover:bg-[#1a43b8]`}>Accept</button>
        <button type="button" disabled={busy} onClick={() => choose(false)} className={`${b} bg-[#1f4fd8] text-white hover:bg-[#1a43b8]`}>Reject</button>
      </span>
    </div>
  );
}
