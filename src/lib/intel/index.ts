/**
 * Browser wiring for the visitor-intelligence tracker (engine: ./core.ts).
 * Starts nothing that collects data: the engine stays inert until the visitor has explicitly opted in.
 * Never requests camera, microphone, location (GPS) or any other device permission, and never reads form fields.
 */
import { trackingEligible } from "@/lib/analytics";
import { createTracker, type ConsentChoice, type Deps, type KeyValue, type Tracker, type TrackerState } from "./core";
import { buildCtx, mapAnalyticsEvent, slugKey } from "./map";
import { setTapHandler } from "./tap";

let tracker: Tracker | null = null;
export const getIntel = (): Tracker | null => tracker;

/* Reactive access for the consent UI (useSyncExternalStore): stable snapshot objects, safe before init. */
const INERT: TrackerState = { eligible: false, needsDecision: false, analytics: false, personalization: false, location: false, active: false };
const subs = new Set<() => void>();
export const subscribeIntel = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
export const getIntelState = (): TrackerState => tracker?.getState() ?? INERT;
export const setIntelConsent = (c: ConsentChoice): Promise<void> => tracker?.setConsent(c) ?? Promise.resolve();
export const eraseIntelData = (): Promise<void> => tracker?.erase() ?? Promise.resolve();

/** localStorage/sessionStorage with an in-memory fallback (private mode, blocked storage). */
function store(kind: "local" | "session"): KeyValue {
  const mem = new Map<string, string>();
  let s: Storage | null = null;
  try { s = kind === "local" ? window.localStorage : window.sessionStorage; } catch { s = null; }
  return {
    get: (k) => { try { return s ? s.getItem(k) : (mem.get(k) ?? null); } catch { return mem.get(k) ?? null; } },
    set: (k, v) => { try { if (s) s.setItem(k, v); else mem.set(k, v); } catch { mem.set(k, v); } },
    remove: (k) => { try { s?.removeItem(k); } catch { /* ignore */ } mem.delete(k); },
  };
}

async function send(body: Record<string, unknown>, o: { beacon?: boolean } = {}) {
  const json = JSON.stringify(body);
  if (o.beacon && typeof navigator.sendBeacon === "function") {
    try {
      if (navigator.sendBeacon("/api/visit", new Blob([json], { type: "application/json" }))) return { ok: true, status: 202 };
    } catch { /* fall through to fetch */ }
  }
  try {
    const r = await fetch("/api/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: json, keepalive: json.length < 60_000, credentials: "omit" });
    return { ok: r.ok, status: r.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function browserDeps(): Deps {
  return {
    local: store("local"),
    session: store("session"),
    send,
    now: () => Date.now(),
    randomHex: (bytes) => Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) => b.toString(16).padStart(2, "0")).join(""),
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    clearTimeout: (h) => window.clearTimeout(h as number),
    setInterval: (fn, ms) => window.setInterval(fn, ms),
    clearInterval: (h) => window.clearInterval(h as number),
    // Same gate as Clarity and the visit e-mail: production build, allowed host, no Do-Not-Track / Global Privacy Control,
    // not an automated browser. VITE_INTEL_ENABLED=false is a public kill switch.
    eligible: () => trackingEligible() && !navigator.webdriver && import.meta.env.VITE_INTEL_ENABLED !== "false",
    isVisible: () => document.visibilityState === "visible",
    path: () => window.location.pathname,
    ctx: () => buildCtx({
      search: window.location.search, referrer: document.referrer, ownHost: window.location.hostname,
      lang: navigator.language, tz: (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })(),
      width: window.screen?.width, height: window.screen?.height, touch: navigator.maxTouchPoints || 0,
    }),
  };
}

export function initIntel(): void {
  if (typeof window === "undefined" || tracker) return;
  const t = createTracker(browserDeps());
  tracker = t;

  setTapHandler((name, tags) => {
    const m = mapAnalyticsEvent(name, tags, window.location.pathname);
    if (!m) return;
    if (m.nav !== undefined) t.pageView(m.nav);
    for (const e of m.events) t.track(e.n, e);
  });

  // Activity (for idle detection): passive, throttled to once a second, no payload read.
  let lastTouch = 0;
  const onActivity = () => { const n = Date.now(); if (n - lastTouch > 1000) { lastTouch = n; t.activity(); } };
  for (const ev of ["pointerdown", "keydown", "touchstart", "scroll"]) window.addEventListener(ev, onActivity, { passive: true, capture: true });

  document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? t.onHide() : t.onVisible()));
  window.addEventListener("pagehide", () => t.onHide());
  window.addEventListener("online", () => t.onOnline());
  window.addEventListener("storage", (e) => t.onStorage(e.key));

  // FAQ interactions. No FAQ UI exists yet: mark any future FAQ item with data-track-faq="<short-key>" (a <details>
  // element, or a button with aria-expanded). Only the fixed key is read — never the question or answer text.
  document.addEventListener("toggle", (e) => {
    const el = e.target as HTMLDetailsElement | null;
    if (el?.tagName === "DETAILS" && el.open && el.dataset.trackFaq) { const k = slugKey(el.dataset.trackFaq); if (k) t.track("faq_expand", { k }); }
  }, true);
  document.addEventListener("click", (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-track-faq]");
    if (el && el.tagName !== "DETAILS" && el.getAttribute("aria-expanded") === "false") { const k = slugKey(el.dataset.trackFaq); if (k) t.track("faq_expand", { k }); }
  }, { capture: true, passive: true });

  t.subscribe(() => subs.forEach((f) => f()));
  t.init();
}
