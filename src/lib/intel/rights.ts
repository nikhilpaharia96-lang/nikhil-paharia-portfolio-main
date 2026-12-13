import { getIntel } from "./index";

/** Visitor-rights calls. Each one needs nothing but the visitor's own secret browser ID (or, for requests, contact details). */
async function post(body: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const res = await fetch("/api/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit" });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  } catch {
    return { ok: false, status: 0, data: {} };
  }
}
const vid = () => getIntel()?.getVid() ?? null;

export const hasVisitorId = () => !!vid();

/** Everything stored for this browser. */
export async function fetchMyData() {
  const id = vid();
  if (!id) return { ok: false as const, error: "This browser has no visitor ID, so nothing is stored for it." };
  const r = await post({ op: "access", vid: id });
  if (r.ok) return { ok: true as const, data: r.data.data };
  return { ok: false as const, error: r.status === 404 ? "Nothing is stored for this browser right now." : r.status === 429 ? "Too many requests — please wait a minute." : "Could not load your data. Please try again." };
}

/** The optional questionnaire. Replaces what was stored before (so it doubles as correction). Needs the personalization choice. */
export async function saveMyProfile(profile: Record<string, unknown>) {
  const id = vid();
  if (!id) return { ok: false as const, error: "Allow personalization first." };
  const r = await post({ op: "profile", vid: id, profile });
  if (r.ok) return { ok: true as const };
  return { ok: false as const, error: r.status === 403 ? "Allow personalization first." : r.status === 400 ? String(r.data.error || "Please check your answers.") : "Could not save. Please try again." };
}

/** For people who no longer have this browser's data (cleared storage, new device). A human verifies before acting. */
export async function sendPrivacyRequest(b: { kind: "access" | "correction" | "deletion"; email?: string; whatsapp?: string; message?: string }) {
  const r = await post({ op: "dsr", ...b });
  if (r.ok) return { ok: true as const };
  return { ok: false as const, error: r.status === 400 ? String(r.data.error || "Please check the form.") : "Could not send right now. Please email me instead." };
}
