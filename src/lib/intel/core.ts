/**
 * Visitor-intelligence browser tracker — the engine.
 *
 * Pure logic: every browser capability (storage, network, timers, clock, randomness, visibility) is injected, so the
 * whole thing is unit-tested in Node without a DOM. The thin browser wiring lives in ./index.ts.
 *
 * PRIVACY RULES THIS FILE ENFORCES
 *  - Nothing is stored or sent until the visitor explicitly opts in. A "no" stores only the decision itself.
 *  - The visitor id is 128 random bits created at opt-in. It is NOT derived from the browser, device, IP or user agent.
 *  - Withdrawal is synchronous: the queue is dropped and timers stop before any network call is made.
 *  - After withdrawal nothing restarts on its own — only an explicit setConsent({analytics:true}) (or a grant made in
 *    another tab of the same browser) turns collection back on. A new visitor id is issued after a full withdrawal.
 *  - Only structured, whitelisted events leave the browser (see shared/intel.ts). No form values, no free text, no query
 *    strings, no user-agent string, no IP address. Collection is also impossible on /admin pages.
 */
import { INTEL_POLICY_VERSION, MAX_BATCH, normalizePath, sanitizeCtx, type EventName } from "../../../shared/intel.js";
import { isPrivatePath } from "../privatePath";

export const KEYS = { consent: "np-intel-consent", vid: "np-intel-vid", pending: "np-intel-pending", session: "np-intel-sess" } as const;

export const TIMING = {
  FLUSH_MS: 5_000,            // wait this long to fill a batch
  HEARTBEAT_MS: 30_000,
  IDLE_MS: 5 * 60_000,        // no interaction for this long → heartbeats pause (server then drops the visitor from "live")
  SESSION_TIMEOUT_MS: 30 * 60_000,
  DEDUPE_MS: 1_500,
  MAX_QUEUE: 100,
  MAX_TRIES: 5,               // per event, for transient failures
  BACKOFF_BASE_MS: 5_000,
  BACKOFF_MAX_MS: 60_000,
  PENDING_MAX_TRIES: 10,
} as const;

/** Events that are counted once per page view (a navigation starts a new "page view"). */
const ONCE_PER_PAGE: ReadonlySet<string> = new Set(["service_view", "pricing_view", "scroll_depth", "faq_expand", "project_view"]);

export interface KeyValue { get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void }
export interface SendResult { ok: boolean; status: number } // status 0 = network failure

export interface Deps {
  local: KeyValue;
  session: KeyValue;
  send(body: Record<string, unknown>, o?: { beacon?: boolean }): Promise<SendResult>;
  now(): number;
  randomHex(bytes: number): string;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(h: unknown): void;
  eligible(): boolean;
  isVisible(): boolean;
  path(): string;
  ctx(): Record<string, unknown>;
}

export interface Consent { a: boolean; p: boolean; l: boolean; t: number; ver: string }
export interface ConsentChoice { analytics: boolean; personalization: boolean; location: boolean; src: "banner" | "center" }
export interface TrackerState {
  eligible: boolean;
  /** True when the visitor has not decided yet, or decided under an older policy version (ask again). */
  needsDecision: boolean;
  analytics: boolean;
  personalization: boolean;
  location: boolean;
  active: boolean;
}

interface QEvent { id: string; n: EventName; p: string; k?: string; v?: number; tries: number }
interface PendingOp { body: Record<string, unknown>; tries: number }
interface SessionRec { sid: string; last: number; c: boolean; x: Record<string, unknown> }

const parse = <T,>(s: string | null): T | null => {
  if (!s) return null;
  try { return JSON.parse(s) as T; } catch { return null; }
};
const permanent = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

export function createTracker(d: Deps) {
  let consent: Consent | null = null;
  let active = false;
  let disabled = false;        // set when the server repeatedly refuses us: stop for the rest of this page load
  let queue: QEvent[] = [];
  let pending: PendingOp[] = [];
  let flushing = false;
  let delivering: Promise<void> | null = null;
  let flushTimer: unknown = null, hbTimer: unknown = null, pendingTimer: unknown = null;
  let fails = 0, pendingFails = 0;
  let lastActivity = d.now();
  let resynced = false;
  let cache: TrackerState | null = null;
  const recent = new Map<string, number>();
  const once = new Set<string>();
  const listeners = new Set<() => void>();

  /* ───────── safe storage ───────── */
  const lget = (k: string) => { try { return d.local.get(k); } catch { return null; } };
  const lset = (k: string, v: string) => { try { d.local.set(k, v); } catch { /* storage unavailable */ } };
  const lrem = (k: string) => { try { d.local.remove(k); } catch { /* ignore */ } };
  const sget = (k: string) => { try { return d.session.get(k); } catch { return null; } };
  const sset = (k: string, v: string) => { try { d.session.set(k, v); } catch { /* ignore */ } };
  const srem = (k: string) => { try { d.session.remove(k); } catch { /* ignore */ } };

  /* ───────── state ───────── */
  function readConsent(): Consent | null {
    const r = parse<Consent>(lget(KEYS.consent));
    return r && typeof r.a === "boolean" && typeof r.p === "boolean" && typeof r.l === "boolean" && typeof r.t === "number" && typeof r.ver === "string" ? r : null;
  }
  function compute(): TrackerState {
    const eligible = d.eligible();
    const current = !!consent && consent.ver === INTEL_POLICY_VERSION;
    return {
      eligible, active, needsDecision: eligible && !current,
      analytics: eligible && current && !!consent!.a,
      personalization: eligible && current && !!consent!.p,
      location: eligible && current && !!consent!.a && !!consent!.l,
    };
  }
  const getState = (): TrackerState => (cache ??= compute());
  function notify() { cache = null; for (const l of [...listeners]) l(); }
  const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };

  /* ───────── pending operations (consent / erase) — persisted so a withdrawal always reaches the server ───────── */
  const loadPending = () => { pending = (parse<PendingOp[]>(lget(KEYS.pending)) ?? []).filter((o) => o && typeof o.body === "object"); };
  const savePending = () => { if (pending.length) lset(KEYS.pending, JSON.stringify(pending)); else lrem(KEYS.pending); };
  function queueOp(body: Record<string, unknown>) {
    if (body.op === "erase") pending = [{ body, tries: 0 }];
    else pending = [...pending.filter((o) => o.body.op !== "consent"), { body, tries: 0 }];
    savePending();
  }
  function deliverPending(): Promise<void> {
    if (delivering) return delivering;
    const run = (async () => {
      while (pending.length) {
        const op = pending[0];
        const res = await d.send(op.body);
        if (res.ok || permanent(res.status)) { pending.shift(); pendingFails = 0; savePending(); continue; }
        op.tries++;
        if (op.tries >= TIMING.PENDING_MAX_TRIES) pending.shift();
        savePending();
        pendingFails++;
        if (pending.length) {
          if (pendingTimer) d.clearTimeout(pendingTimer);
          pendingTimer = d.setTimeout(() => { pendingTimer = null; void deliverPending(); }, backoff(pendingFails));
        }
        return;
      }
    })();
    delivering = run;
    void run.finally(() => { if (delivering === run) delivering = null; });
    return run;
  }
  const backoff = (n: number) => Math.min(TIMING.BACKOFF_MAX_MS, TIMING.BACKOFF_BASE_MS * 2 ** Math.max(0, n - 1));

  /* ───────── session ───────── */
  function ensureSession(announce: boolean): SessionRec {
    const now = d.now();
    const cur = parse<SessionRec>(sget(KEYS.session));
    if (cur && typeof cur.sid === "string" && now - cur.last <= TIMING.SESSION_TIMEOUT_MS) {
      cur.last = now;
      sset(KEYS.session, JSON.stringify(cur));
      return cur;
    }
    const fresh: SessionRec = { sid: d.randomHex(12), last: now, c: false, x: d.ctx() };
    sset(KEYS.session, JSON.stringify(fresh));
    // A session that restarts while the tab is open has no landing page yet — record where the visitor is now.
    if (announce && cur && active) enqueue({ n: "page_view", p: d.path() });
    return fresh;
  }
  function markCtxSent(sid: string) {
    const cur = parse<SessionRec>(sget(KEYS.session));
    if (cur && cur.sid === sid && !cur.c) { cur.c = true; cur.x = {}; sset(KEYS.session, JSON.stringify(cur)); }
  }

  /* ───────── collection ───────── */
  function startTimers() {
    if (!hbTimer) hbTimer = d.setInterval(tick, TIMING.HEARTBEAT_MS);
  }
  function stopTimers() {
    if (flushTimer) d.clearTimeout(flushTimer);
    if (hbTimer) d.clearInterval(hbTimer);
    flushTimer = hbTimer = null;
  }
  function activate(announcePage: boolean) {
    if (active || disabled || !compute().analytics) return;
    active = true;
    lastActivity = d.now();
    startTimers();
    ensureSession(false);
    if (announcePage) { onceReset(); track("page_view", { p: d.path() }); } // through the normal duplicate filter
    notify();
  }
  /** Synchronous and total: nothing queued survives, nothing is sent afterwards. */
  function deactivate() {
    const was = active;
    active = false;
    queue = [];
    stopTimers();
    recent.clear(); once.clear();
    srem(KEYS.session);
    resynced = false;
    if (was) notify();
  }
  const onceReset = () => once.clear();

  function enqueue(e: { n: EventName; p: string; k?: string; v?: number }) {
    if (isPrivatePath(e.p)) return;
    queue.push({ id: d.randomHex(8), n: e.n, p: normalizePath(e.p), ...(e.k ? { k: e.k } : {}), ...(e.v !== undefined ? { v: e.v } : {}), tries: 0 });
    if (queue.length > TIMING.MAX_QUEUE) queue.shift();
    if (queue.length >= MAX_BATCH) void flush();
    else scheduleFlush(TIMING.FLUSH_MS);
  }
  function scheduleFlush(ms: number) {
    if (!active || flushTimer) return;
    flushTimer = d.setTimeout(() => { flushTimer = null; void flush(); }, ms);
  }
  function pushHeartbeat() {
    const path = d.path();
    if (isPrivatePath(path)) return;
    ensureSession(true);
    queue = queue.filter((e) => e.n !== "heartbeat"); // coalesce: at most one pending heartbeat
    queue.push({ id: d.randomHex(8), n: "heartbeat", p: normalizePath(path), tries: 0 });
  }
  function tick() {
    if (!active || !d.isVisible() || d.now() - lastActivity >= TIMING.IDLE_MS) return;
    pushHeartbeat();
    void flush();
  }

  function track(n: EventName, o: { p?: string; k?: string; v?: number } = {}) {
    if (!active || disabled) return;
    const raw = o.p ?? d.path();
    if (isPrivatePath(raw)) return;
    const sig = `${n}|${normalizePath(raw)}|${o.k ?? ""}|${o.v ?? ""}`;
    const now = d.now();
    const last = recent.get(sig);
    if (last !== undefined && now - last < TIMING.DEDUPE_MS) return;          // double-fire (double click, strict mode)
    if (ONCE_PER_PAGE.has(n)) { if (once.has(sig)) return; once.add(sig); }
    recent.set(sig, now);
    if (recent.size > 200) for (const [k, t] of recent) if (now - t > TIMING.DEDUPE_MS) recent.delete(k);
    activity();
    ensureSession(true);
    enqueue({ n, p: raw, k: o.k, v: o.v });
  }
  /** SPA navigation: starts a new page view. */
  function pageView(path: string) {
    if (!active || disabled) return;
    onceReset();
    track("page_view", { p: path });
  }

  function activity() {
    const now = d.now();
    const wasIdle = active && now - lastActivity >= TIMING.IDLE_MS;
    lastActivity = now;
    if (wasIdle && d.isVisible()) { pushHeartbeat(); void flush(); }
  }

  async function flush(o: { beacon?: boolean } = {}): Promise<void> {
    if (flushTimer) { d.clearTimeout(flushTimer); flushTimer = null; }
    if (!active || disabled || !queue.length) return;
    if (flushing && !o.beacon) return;
    flushing = true;
    try {
      for (let round = 0; round < (o.beacon ? 3 : 50) && queue.length && active; round++) {
        if (pending.length && !o.beacon) {
          await deliverPending();
          if (!active) return;
          if (pending.length) { scheduleFlush(backoff(Math.max(1, pendingFails))); return; }
        }
        const vid = lget(KEYS.vid);
        if (!vid) { deactivate(); return; }
        const s = ensureSession(false);
        const batch = queue.slice(0, MAX_BATCH);
        const body: Record<string, unknown> = {
          op: "collect", vid, sid: s.sid,
          events: batch.map(({ id, n, p, k, v }) => ({ id, n, p, ...(k ? { k } : {}), ...(v !== undefined ? { v } : {}) })),
        };
        if (!s.c) body.ctx = sanitizeCtx(s.x);
        let res: SendResult;
        try { res = await d.send(body, { beacon: o.beacon }); } catch { res = { ok: false, status: 0 }; }
        if (!active) return;                                  // withdrawn while the request was in flight
        if (res.ok) {
          queue = queue.filter((e) => !batch.includes(e));
          fails = 0; resynced = false;
          markCtxSent(s.sid);
          continue;
        }
        failure(res.status, batch);
        return;
      }
    } finally {
      flushing = false;
    }
  }

  function failure(status: number, batch: QEvent[]) {
    const drop = () => { queue = queue.filter((e) => !batch.includes(e)); };
    if (status === 403) {
      // The server has no (or no longer has a) consent record for this id. Re-send our stored consent once; if the
      // server still refuses, stop collecting for the rest of this page load rather than loop.
      if (!resynced && consent?.a) {
        resynced = true;
        const vid = lget(KEYS.vid);
        if (vid) queueOp({ op: "consent", vid, analytics: consent.a, personalization: consent.p, location: consent.l, src: "banner" });
        scheduleFlush(0);
      } else { disabled = true; deactivate(); }
      return;
    }
    if (status === 409) { srem(KEYS.session); drop(); scheduleFlush(0); return; }   // session id clash: start a new session
    if (permanent(status)) { drop(); if (queue.length) scheduleFlush(TIMING.FLUSH_MS); return; } // poison batch: never retry forever
    // transient (network, 429, 5xx): keep the same events (same ids → the server de-duplicates a retry that actually landed)
    for (const e of batch) e.tries++;
    queue = queue.filter((e) => e.tries < TIMING.MAX_TRIES);
    fails++;
    scheduleFlush(backoff(fails));
  }

  /* ───────── public API ───────── */
  function init() {
    consent = readConsent();
    loadPending();
    if (!d.eligible()) { notify(); return; }
    if (compute().analytics) activate(false);          // restores an EXPLICIT earlier opt-in only
    if (pending.length) void deliverPending();           // finish any withdrawal / erase that never reached the server
    notify();
  }

  async function setConsent(c: ConsentChoice): Promise<void> {
    if (!d.eligible()) return;
    const analytics = c.analytics, personalization = c.personalization, location = c.analytics && c.location;
    if (!analytics) deactivate();                        // FIRST, synchronously — before storage or network
    let vid = lget(KEYS.vid);
    if ((analytics || personalization) && !vid) { vid = d.randomHex(16); lset(KEYS.vid, vid); }
    consent = { a: analytics, p: personalization, l: location, t: d.now(), ver: INTEL_POLICY_VERSION };
    lset(KEYS.consent, JSON.stringify(consent));
    if (vid) {
      queueOp({ op: "consent", vid, analytics, personalization, location, src: c.src });
      if (!analytics && !personalization) lrem(KEYS.vid);   // everything off → the identifier is dropped locally too
    }
    disabled = false;
    if (analytics) activate(true);
    notify();
    await deliverPending();
  }

  /** Permanently delete this browser's data on the server and locally. */
  async function erase(): Promise<void> {
    deactivate();
    const vid = lget(KEYS.vid);
    lrem(KEYS.vid);
    consent = { a: false, p: false, l: false, t: d.now(), ver: INTEL_POLICY_VERSION };
    lset(KEYS.consent, JSON.stringify(consent));
    if (vid) queueOp({ op: "erase", vid });
    notify();
    await deliverPending();
  }

  /** Another tab changed the stored consent: follow it immediately. */
  function onStorage(key: string | null) {
    if (key !== null && key !== KEYS.consent) return;
    consent = readConsent();
    if (!compute().analytics) deactivate();
    else activate(true);
    notify();
  }

  /** Page is being hidden/closed: send what is queued (plus a last heartbeat carrying the exit page) via beacon. */
  function onHide() {
    if (!active) return;
    pushHeartbeat();
    void flush({ beacon: true });
  }

  return {
    init, setConsent, erase, track, pageView, activity, flush, onHide, onStorage, subscribe, getState,
    getVid: () => lget(KEYS.vid),
    /** Called when the tab becomes visible again. */
    onVisible: () => { if (active) { activity(); pushHeartbeat(); void flush(); } },
    onOnline: () => { if (active && queue.length) void flush(); if (pending.length) void deliverPending(); },
  };
}

export type Tracker = ReturnType<typeof createTracker>;
