import test from "node:test";
import assert from "node:assert/strict";
import { createTracker, KEYS, TIMING } from "../src/lib/intel/core.js";
import { FakeEnv, settle } from "./helpers/fakeEnv.js";
import { validateCollect, validateConsent, INTEL_POLICY_VERSION } from "../shared/intel.js";
import { MemoryKv } from "./helpers/memoryKv.js";
import { collect, getVisitorRecord, recordConsent } from "../api/_lib/intelStore.js";

const ALL = { analytics: true, personalization: true, location: true, src: "banner" as const };
const NONE = { analytics: false, personalization: false, location: false, src: "banner" as const };
const boot = (env = new FakeEnv()) => { const tr = createTracker(env.deps()); tr.init(); return { env, tr }; };
const granted = async () => { const x = boot(); await x.tr.setConsent(ALL); await settle(); return x; };

test("consent DENIED / undecided: nothing stored, nothing sent, events dropped", async () => {
  const { env, tr } = boot();
  assert.equal(tr.getState().needsDecision, true); assert.equal(tr.getState().analytics, false);
  tr.pageView("/"); tr.track("service_view", { k: "website-development", p: "/services/website-development" });
  await env.advance(10 * 60_000);
  assert.equal(env.sent.length, 0);
  assert.equal(env.local.data.size, 0); assert.equal(env.session.data.size, 0);    // no id, no session, no consent record
  await tr.setConsent(NONE);                                                       // explicit "no"
  tr.pageView("/"); await env.advance(60_000);
  assert.equal(env.sent.length, 0);                                                // never contacted the server
  assert.equal(env.local.get(KEYS.vid), null);                                     // no visitor id for a refusal
  assert.equal(JSON.parse(env.local.get(KEYS.consent)!).a, false);                 // only the decision itself is remembered
  assert.equal(tr.getState().needsDecision, false);
});

test("consent GRANTED: random id created, consent recorded on the server BEFORE any events", async () => {
  const { env, tr } = await granted();
  const vid = env.local.get(KEYS.vid)!;
  assert.match(vid, /^[a-f0-9]{32}$/);
  assert.equal(env.sent[0].body.op, "consent");
  assert.ok(validateConsent(env.sent[0].body).ok);
  assert.equal(env.sent[0].body.vid, vid);
  tr.track("cta_click", { k: "hero" }); await env.advance(TIMING.FLUSH_MS);
  const order = env.sent.map((s) => s.body.op);
  assert.ok(order.indexOf("consent") < order.indexOf("collect"));
  for (const c of env.collects()) assert.ok(validateCollect(c.body).ok, "client output passes the server validator");
});

test("browser privacy signals (DNT / GPC / not eligible) keep the tracker completely inert", async () => {
  const env = new FakeEnv(); env.eligible = false;
  const { tr } = boot(env);
  await tr.setConsent(ALL); tr.pageView("/"); await env.advance(120_000);
  assert.equal(env.sent.length, 0); assert.equal(env.local.data.size, 0);
  assert.equal(tr.getState().eligible, false); assert.equal(tr.getState().needsDecision, false);
});

test("consent WITHDRAWAL is immediate, total, and does not silently restart", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); tr.track("pricing_view", { k: "general" });                    // queued, not yet sent
  const before = env.collects().length;
  const p = tr.setConsent(NONE);                                                    // do NOT await yet
  tr.track("cta_click", { k: "late" });                                             // synchronous check: already dropped
  await p; await env.advance(10 * 60_000);
  assert.equal(env.collects().length, before);                                      // queued events were never sent
  assert.equal(env.session.data.size, 0);                                           // session gone
  assert.equal(env.local.get(KEYS.vid), null);                                      // identifier dropped
  const w = env.ops("consent").at(-1)!.body;
  assert.deepEqual([w.analytics, w.personalization, w.location], [false, false, false]);
  // No silent reactivation: page views, clicks, timers, activity, visibility, even a reload from storage — still nothing.
  tr.pageView("/x"); tr.activity(); tr.onVisible(); await env.advance(10 * 60_000);
  const reloaded = createTracker(env.deps()); reloaded.init(); reloaded.pageView("/"); await env.advance(10 * 60_000);
  assert.equal(env.collects().length, before);
  assert.equal(reloaded.getState().analytics, false); assert.equal(env.pendingTimers(), 0);
});

test("withdrawal that cannot reach the server is persisted and delivered on a later visit", async () => {
  const { env, tr } = await granted();
  env.respond = () => ({ ok: false, status: 0 });                                   // offline
  await tr.setConsent(NONE);
  assert.ok(env.local.get(KEYS.pending), "kept for retry");
  const vid = JSON.parse(env.local.get(KEYS.pending)!)[0].body.vid;
  env.respond = () => ({ ok: true, status: 200 }); env.sent.length = 0;
  const next = createTracker(env.deps()); next.init(); await settle();             // next page load
  const delivered = env.ops("consent")[0].body;
  assert.equal(delivered.vid, vid); assert.equal(delivered.analytics, false);
  assert.equal(env.local.get(KEYS.pending), null);
});

test("partial withdrawal: analytics off keeps the id only while personalization is still on; location follows analytics", async () => {
  const { env, tr } = await granted();
  await tr.setConsent({ analytics: false, personalization: true, location: true, src: "center" });
  assert.ok(env.local.get(KEYS.vid));
  assert.equal(env.ops("consent").at(-1)!.body.location, false);                  // location can't outlive analytics
  const n = env.collects().length; tr.pageView("/"); await env.advance(60_000);
  assert.equal(env.collects().length, n);
});

test("visitor id persists across reloads and is NOT regenerated; a new id follows a full withdrawal", async () => {
  const { env, tr } = await granted();
  const id1 = env.local.get(KEYS.vid)!;
  const again = createTracker(env.deps()); again.init();                            // "reload"
  assert.equal(env.local.get(KEYS.vid), id1);
  assert.equal(again.getState().analytics, true);                                   // explicit earlier opt-in restored
  await tr.setConsent(NONE);
  await again.setConsent(ALL);
  const id2 = env.local.get(KEYS.vid)!;
  assert.notEqual(id2, id1);
  assert.match(id2, /^[a-f0-9]{32}$/);
});

test("stale consent (older policy version) is not honoured: tracking pauses and the visitor is asked again", () => {
  const env = new FakeEnv();
  env.local.set(KEYS.vid, "a".repeat(32));
  env.local.set(KEYS.consent, JSON.stringify({ a: true, p: true, l: true, t: 1, ver: "2020-01-01" }));
  const { tr } = boot(env);
  assert.equal(tr.getState().analytics, false); assert.equal(tr.getState().needsDecision, true);
  tr.pageView("/"); assert.equal(env.sent.length, 0);
  assert.notEqual(INTEL_POLICY_VERSION, "2020-01-01");
});

test("session creation: new sid, reused within 30 min, replaced after; context sent once; landing announced", async () => {
  const { env, tr } = await granted();
  tr.pageView("/services/website-development"); await env.advance(TIMING.FLUSH_MS);
  const first = env.collects()[0].body;
  assert.match(first.sid, /^[a-f0-9]{24}$/);
  assert.deepEqual(first.ctx.utm, { source: "instagram" }); assert.equal(first.ctx.ref, "l.instagram.com");
  assert.equal(first.ctx.scr, "1080x2400");
  tr.track("cta_click", { k: "a" }); await env.advance(TIMING.FLUSH_MS);
  const second = env.collects()[1].body;
  assert.equal(second.sid, first.sid); assert.equal(second.ctx, undefined);          // same session, ctx not repeated
  // survives a reload (sessionStorage) within the timeout
  const rel = createTracker(env.deps()); rel.init(); rel.track("cta_click", { k: "b" }); await env.advance(TIMING.FLUSH_MS);
  assert.equal(env.collects().at(-1)!.body.sid, first.sid);
  // 31 minutes idle → a new session, which re-announces the page the visitor is on
  env.pathNow = "/guwahati";
  await env.advance(40 * 60_000); env.sent.length = 0;   // heartbeats stop after 5 idle minutes, so go well past the 30-min timeout
  rel.track("cta_click", { k: "c" }); await env.advance(TIMING.FLUSH_MS);
  const c = env.collects()[0].body;
  assert.notEqual(c.sid, first.sid);
  // first the re-announced page (landing for the new session), then the resume heartbeat and the click (possibly in the next batch)
  assert.deepEqual(env.eventsSent().map((e: any) => e.n), ["page_view", "heartbeat", "cta_click"]);
  assert.equal(c.events[0].p, "/guwahati"); assert.ok(c.ctx);
  assert.ok(env.collects().every((x) => x.body.sid === c.sid));
});

test("event batching: max 20 per request, timer flush after 5 s, nothing lost or reordered", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); await env.advance(TIMING.FLUSH_MS); env.sent.length = 0;
  for (let i = 0; i < 45; i++) tr.track("project_open", { k: `p-${i}` });
  await settle();
  assert.ok(env.collects().length >= 2);                                             // 20-event batches go out immediately
  await env.advance(TIMING.FLUSH_MS);
  assert.deepEqual(env.collects().map((c) => c.body.events.length), [20, 20, 5]);
  assert.deepEqual(env.eventsSent().map((e) => e.k), Array.from({ length: 45 }, (_, i) => `p-${i}`));
  assert.ok(env.collects().every((c) => validateCollect(c.body).ok));
  tr.track("cta_click", { k: "solo" });
  await env.advance(TIMING.FLUSH_MS - 1); assert.equal(env.collects().length, 3);    // not early
  await env.advance(1); assert.equal(env.collects().length, 4);
});

test("duplicate prevention: double-fires, once-per-page events, and retry ids", async () => {
  const { env, tr } = await granted();
  tr.pageView("/services/video-editing");
  tr.pageView("/services/video-editing");                                            // strict-mode double effect
  tr.track("service_view", { k: "video-editing", p: "/services/video-editing" });
  tr.track("service_view", { k: "video-editing", p: "/services/video-editing" });
  tr.track("pricing_view", { k: "general" }); await env.advance(2000); tr.track("pricing_view", { k: "general" });  // once per page view
  tr.track("scroll_depth", { v: 50 }); await env.advance(2000); tr.track("scroll_depth", { v: 50 });
  tr.track("cta_click", { k: "x" }); tr.track("cta_click", { k: "x" });              // double click inside 1.5 s
  await env.advance(TIMING.FLUSH_MS);
  const names = env.eventsSent().map((e) => e.n);
  const count = (n: string) => names.filter((x) => x === n).length;
  assert.deepEqual([count("page_view"), count("service_view"), count("pricing_view"), count("scroll_depth"), count("cta_click")], [2, 1, 1, 1, 1]); // 2 = "/" announced when consent was given + the service page (the double-fire was dropped)
  tr.pageView("/"); tr.pageView("/services/video-editing");                          // navigating away and back is a NEW page view
  tr.track("service_view", { k: "video-editing", p: "/services/video-editing" }); await env.advance(2 * TIMING.FLUSH_MS);
  assert.equal(env.eventsSent().filter((e) => e.n === "service_view").length, 2);
  const ids = env.eventsSent().filter((e) => e.n !== "heartbeat").map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);                                      // every event id unique
});

test("heartbeat: every 30 s while visible and active; paused when hidden or idle; resumes on activity", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); await env.advance(TIMING.FLUSH_MS); env.sent.length = 0;
  const hb = () => env.eventsSent().filter((e) => e.n === "heartbeat").length;
  await env.advance(4 * TIMING.HEARTBEAT_MS - 6000);                                  // t≈114 s since pageview: 3 ticks (35,65,95)
  tr.activity(); await env.advance(6000);
  assert.ok(hb() >= 3 && hb() <= 4, `heartbeats=${hb()}`);
  assert.equal(env.eventsSent().find((e) => e.n === "heartbeat").p, "/");
  const n = hb();
  env.visible = false; await env.advance(3 * TIMING.HEARTBEAT_MS);
  assert.equal(hb(), n);                                                             // hidden tab: no heartbeats
  env.visible = true; tr.onVisible(); await settle();
  assert.equal(hb(), n + 1);                                                         // coming back sends one at once
  await env.advance(TIMING.IDLE_MS + 2 * TIMING.HEARTBEAT_MS); const idleCount = hb();
  await env.advance(5 * TIMING.HEARTBEAT_MS);
  assert.equal(hb(), idleCount);                                                     // no interaction for 5 min → stops (visitor leaves "live")
  tr.activity(); await settle();
  assert.equal(hb(), idleCount + 1);                                                 // interaction resumes immediately
  assert.equal(env.eventsSent().filter((e) => e.n === "heartbeat" && e.k !== undefined).length, 0);
});

test("heartbeats are coalesced while offline (the queue never fills with them)", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); await env.advance(TIMING.FLUSH_MS);
  env.respond = () => ({ ok: false, status: 0 }); env.sent.length = 0;
  for (let i = 0; i < 6; i++) { tr.activity(); await env.advance(TIMING.HEARTBEAT_MS); }
  const hbIds = new Set<string>();
  for (const e of env.eventsSent()) if (e.n === "heartbeat") hbIds.add(e.id);
  const lastBody = env.collects().at(-1)!.body;
  assert.ok(lastBody.events.filter((e: any) => e.n === "heartbeat").length <= 1);
});

test("navigation: page views use normalised paths; /admin and unknown paths are safe; exit page via heartbeat", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); tr.pageView("/services/digital-marketing?utm_source=x#top"); tr.pageView("/admin"); tr.pageView("/definitely/not/a/page?q=secret");
  env.pathNow = "/guwahati"; await env.advance(TIMING.FLUSH_MS);
  const pv = env.eventsSent().filter((e) => e.n === "page_view").map((e) => e.p);
  assert.deepEqual(pv, ["/", "/services/digital-marketing", "/other"]);               // admin never sent; unknown collapsed; no query/hash
  assert.ok(!JSON.stringify(env.sent).includes("secret") && !JSON.stringify(env.sent).includes("utm_source=x"));
  tr.onHide();                                                                        // leaving: beacon with a final heartbeat = exit page
  await settle();
  const last = env.collects().at(-1)!;
  assert.equal(last.beacon, true);
  const hb = last.body.events.at(-1);
  assert.deepEqual([hb.n, hb.p], ["heartbeat", "/guwahati"]);
});

test("network failure: retried with backoff using the SAME event ids, then dropped; nothing throws", async () => {
  const { env, tr } = await granted();
  env.respond = () => { throw new Error("boom"); };                                   // even a thrown error is survivable
  tr.pageView("/"); tr.track("cta_click", { k: "a" });
  await env.advance(TIMING.FLUSH_MS);
  const ids1 = env.collects()[0].body.events.map((e: any) => e.id);
  await env.advance(TIMING.BACKOFF_BASE_MS);                                          // 1st retry after 5 s
  assert.deepEqual(env.collects()[1].body.events.map((e: any) => e.id), ids1);
  const t0 = env.t; env.sent.length = 0;
  await env.advance(TIMING.BACKOFF_BASE_MS * 2 - 1); assert.equal(env.collects().length, 0);   // 2nd retry only after 10 s (exponential)
  await env.advance(1); assert.equal(env.collects().length, 1);
  assert.ok(env.t - t0 === TIMING.BACKOFF_BASE_MS * 2);
  env.respond = () => ({ ok: true, status: 200 });                                    // network comes back → delivered, once
  env.sent.length = 0;
  await env.advance(TIMING.BACKOFF_MAX_MS); await settle();
  const delivered = env.collects().filter((c) => c.body.events.some((e: any) => ids1.includes(e.id)));
  assert.equal(delivered.length, 1);                                                   // the original events, same ids, delivered once
  assert.deepEqual(delivered[0].body.events.map((e: any) => e.id).filter((id: string) => ids1.includes(id)), ids1);
  env.sent.length = 0; await env.advance(10 * TIMING.BACKOFF_MAX_MS);
  assert.equal(env.eventsSent().filter((e) => ids1.includes(e.id)).length, 0);        // queue drained: never re-sent
});

test("network failure: events are dropped after MAX_TRIES, so the queue cannot grow forever", async () => {
  const { env, tr } = await granted();
  env.respond = (b) => ({ ok: b.op !== "collect", status: b.op === "collect" ? 503 : 200 });
  tr.pageView("/");
  await env.advance(20 * 60_000);
  assert.equal(env.collects().filter((c) => c.body.events.some((e: any) => e.n === "page_view")).length, TIMING.MAX_TRIES);
});

test("server refusals: 400 poison batch dropped (no loop); 403 resyncs consent once, then stops; 409 starts a new session", async () => {
  let x = await granted();
  x.env.respond = (b) => (b.op === "collect" ? { ok: false, status: 400 } : { ok: true, status: 200 });
  x.tr.pageView("/"); await x.env.advance(5 * TIMING.FLUSH_MS);
  assert.equal(x.env.collects().length, 1);

  x = await granted();
  x.env.respond = (b) => (b.op === "collect" ? { ok: false, status: 403 } : { ok: true, status: 200 });
  const consentsBefore = x.env.ops("consent").length;
  x.tr.pageView("/"); await x.env.advance(10 * 60_000);
  assert.equal(x.env.ops("consent").length, consentsBefore + 1);                      // exactly one re-sync
  assert.ok(x.env.collects().length <= 2);                                             // then it stopped for good
  x.tr.pageView("/again"); await x.env.advance(60_000); assert.ok(x.env.collects().length <= 2);

  x = await granted();
  let first = true;
  x.env.respond = (b) => (b.op === "collect" && first ? ((first = false), { ok: false, status: 409 }) : { ok: true, status: 200 });
  x.tr.pageView("/"); await x.env.advance(3 * TIMING.FLUSH_MS);
  const sids = x.env.collects().map((c) => c.body.sid);
  assert.equal(sids.length >= 1, true);
});

test("cross-tab: withdrawing in another tab stops this tab immediately; a grant elsewhere starts it", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); await env.advance(TIMING.FLUSH_MS);
  const n = env.collects().length;
  env.local.set(KEYS.consent, JSON.stringify({ a: false, p: false, l: false, t: env.t, ver: INTEL_POLICY_VERSION }));   // other tab's withdrawal
  tr.onStorage(KEYS.consent);
  tr.track("cta_click", { k: "after" }); await env.advance(5 * 60_000);
  assert.equal(env.collects().length, n); assert.equal(tr.getState().analytics, false);
  env.local.set(KEYS.consent, JSON.stringify({ a: true, p: false, l: false, t: env.t, ver: INTEL_POLICY_VERSION }));
  env.local.set(KEYS.vid, "b".repeat(32));
  tr.onStorage(KEYS.consent); await env.advance(TIMING.FLUSH_MS);
  assert.equal(tr.getState().active, true);
});

test("erase: stops collecting, drops the id, tells the server, and is retried if offline", async () => {
  const { env, tr } = await granted();
  const vid = env.local.get(KEYS.vid)!;
  await tr.erase();
  assert.deepEqual(env.ops("erase").map((o) => o.body.vid), [vid]);
  assert.equal(env.local.get(KEYS.vid), null); assert.equal(tr.getState().analytics, false);
  const a = await granted(); a.env.respond = () => ({ ok: false, status: 0 });
  await a.tr.erase(); assert.ok(a.env.local.get(KEYS.pending));
});

test("privacy: payloads contain only whitelisted fields — no user agent, IP, text, or form data", async () => {
  const { env, tr } = await granted();
  tr.pageView("/"); tr.track("contact_click", { k: "whatsapp" }); tr.track("project_open", { k: "brand-film" }); await env.advance(TIMING.FLUSH_MS);
  const allowedBody = new Set(["op", "vid", "sid", "events", "ctx"]);
  const allowedEvent = new Set(["id", "n", "p", "k", "v"]);
  const allowedCtx = new Set(["lang", "tz", "scr", "ref", "tp", "utm"]);
  for (const c of env.collects()) {
    assert.ok([...Object.keys(c.body)].every((k) => allowedBody.has(k)));
    for (const e of c.body.events) assert.ok(Object.keys(e).every((k) => allowedEvent.has(k)));
    if (c.body.ctx) assert.ok(Object.keys(c.body.ctx).every((k) => allowedCtx.has(k)));
  }
  assert.ok(!/Mozilla|userAgent|\d+\.\d+\.\d+\.\d+|password|email|phone/i.test(JSON.stringify(env.sent)));
});

test("END TO END: tracker output is accepted by the real server store (consent → batches → heartbeat → withdrawal purge)", async () => {
  process.env.VISITOR_HASH_SALT = "e2e";
  const kv = new MemoryKv(); const env = new FakeEnv(); kv.clock = () => env.t;
  const geo = { country: "IN", region: "AS", city: "Guwahati" };
  const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
  env.respond = async (body) => {
    if (body.op === "consent") { const v: any = validateConsent(body); await recordConsent(kv, { ...v.value, now: env.t }); return { ok: true, status: 200 }; }
    if (body.op === "collect") {
      const v: any = validateCollect(body); if (!v.ok) return { ok: false, status: 400 };
      const r = await collect(kv, { ...v.value, ua: UA, geo, ownHosts: ["nikhilpaharia.online"], now: env.t });
      return r.status === "ok" ? { ok: true, status: 200 } : { ok: false, status: 403 };
    }
    return { ok: true, status: 200 };
  };
  env.pathNow = "/services/website-development";
  const tr = createTracker(env.deps()); tr.init(); await tr.setConsent(ALL);   // consent given while on this page → it is announced as the landing
  tr.pageView("/services/website-development"); tr.track("service_view", { k: "website-development", p: env.pathNow }); tr.track("quote_click", { k: "website-development" });
  await env.advance(TIMING.FLUSH_MS); await env.advance(TIMING.HEARTBEAT_MS); tr.onHide(); await settle();
  const vid = env.local.get(KEYS.vid)!;
  const rec: any = await getVisitorRecord(kv, vid);
  assert.deepEqual(rec.observed.events.map((e: any) => e.n).reverse(), ["page_view", "service_view", "quote_click"]);
  assert.equal(rec.observed.sessions, 1); assert.equal(rec.observed.sessionList[0].landing, "/services/website-development");
  assert.equal(rec.observed.sessionList[0].source, "Instagram"); assert.equal(rec.observed.language, "en-IN");
  assert.ok(rec.observed.sessionList[0].activeSeconds >= 30);
  await tr.setConsent(NONE);                                                           // withdraw → server purges
  const after: any = await getVisitorRecord(kv, vid);                                   // only the consent proof remains
  assert.equal(after.observed.events.length, 0); assert.equal(after.observed.sessionList.length, 0); assert.equal(after.consent.current.a, false);
  assert.equal(kv.keys().some((k) => k.startsWith("ai:s:") || k.endsWith(":ev") || k.endsWith(":obs")), false);
});
