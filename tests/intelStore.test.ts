import test from "node:test";
import assert from "node:assert/strict";
process.env.VISITOR_HASH_SALT = "test-salt-for-intel";
import { MemoryKv } from "./helpers/memoryKv.js";
import { collect, contactHash, eraseVisitor, getVisitorRecord, K, LIMITS, listLive, listVisitors, recordConsent, saveProfile } from "../api/_lib/intelStore.js";
import { normalizePath, validateCollect, validateConsent, validateEvent, validateProfile } from "../shared/intel.js";

const VID = "a".repeat(32), VID2 = "b".repeat(32);
const SID = "1".repeat(24), SID2 = "2".repeat(24);
const T0 = Date.UTC(2026, 11, 10, 6, 0, 0);
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
const geo = { country: "IN", region: "AS", city: "Guwahati" };
const ev = (id: string, n: string, extra: Record<string, unknown> = {}) => ({ id, n, p: "/", ...extra });
const ok = <T,>(r: { ok: boolean } & any): T => { assert.ok(r.ok, JSON.stringify(r)); return r.value; };
const consentAll = { analytics: true, personalization: true, location: true, src: "banner" as const };

function setup() { const kv = new MemoryKv(); kv.clock = () => T0; return kv; }
async function visit(kv: MemoryKv, now: number, events: any[], o: { vid?: string; sid?: string; ctx?: any } = {}) {
  const v = ok<any>(validateCollect({ vid: o.vid ?? VID, sid: o.sid ?? SID, ctx: o.ctx, events }));
  return collect(kv, { ...v, ua: UA, geo, ownHosts: ["nikhilpaharia.online"], now });
}

test("validation: events, paths, keys and batches are strict", () => {
  assert.equal(normalizePath("/services/website-development?x=1"), "/services/website-development");
  assert.equal(normalizePath("/services/../../etc"), "/other");
  assert.equal(normalizePath("/random-" + "x".repeat(500)), "/other");
  assert.equal(validateEvent(ev("abcdefgh", "hack")).ok, false);
  assert.equal(validateEvent(ev("abcdefgh", "service_view", { k: "not-a-service" })).ok, false);
  assert.equal(validateEvent(ev("abcdefgh", "project_open")).ok, false);                       // key required
  assert.equal(validateEvent(ev("abcdefgh", "faq_expand", { k: "<script>" })).ok, false);
  assert.equal(validateEvent(ev("abcdefgh", "scroll_depth", { v: 33 })).ok, false);
  assert.equal(validateEvent(ev("abcdefgh", "scroll_depth", { v: 50 })).ok, true);
  assert.equal(validateEvent(ev("abc", "page_view")).ok, false);                                // short id
  assert.equal(validateCollect({ vid: "nope", sid: SID, events: [ev("abcdefgh", "page_view")] }).ok, false);
  assert.equal(validateCollect({ vid: VID, sid: SID, events: [] }).ok, false);
  assert.equal(validateCollect({ vid: VID, sid: SID, events: Array.from({ length: 21 }, (_, i) => ev(`event${i}xx`, "page_view")) }).ok, false);
  const mixed = ok<any>(validateCollect({ vid: VID, sid: SID, events: [ev("abcdefgh", "page_view"), ev("bad", "nope")] }));
  assert.equal(mixed.events.length, 1); assert.equal(mixed.rejected, 1);
  const c = ok<any>(validateCollect({ vid: VID, sid: SID, ctx: { lang: "en-IN", tz: "Asia/Kolkata", scr: "1080x2400", ref: "L.Instagram.com", utm: { source: "ig", campaign: "<b>x</b>" } }, events: [ev("abcdefgh", "page_view")] }));
  assert.deepEqual(c.ctx.utm, { source: "ig" });                                                // unsafe utm dropped
  assert.equal(validateConsent({ vid: VID, analytics: "yes", personalization: false, location: false, src: "banner" }).ok, false);
});

test("consent: unknown 'no' stores nothing; first grant creates the visitor with an admin-facing number", async () => {
  const kv = setup();
  assert.equal((await recordConsent(kv, { vid: VID, analytics: false, personalization: false, location: false, src: "banner", now: T0 })).status, "noop");
  assert.equal(kv.keys().length, 0);
  assert.equal((await recordConsent(kv, { vid: VID, ...consentAll, now: T0 })).status, "ok");
  const rec = await getVisitorRecord(kv, VID);
  assert.equal(rec!.number, 1);
  assert.equal(rec!.observed.firstSeen, T0);
  assert.equal(rec!.consent.current!.a, true);
  assert.equal((await recordConsent(kv, { vid: VID, ...consentAll, now: T0 + 1 })).status, "unchanged"); // idempotent
  assert.equal(rec!.consent.history.length, 1);
  assert.equal((await recordConsent(kv, { vid: VID2, ...consentAll, now: T0 })).status, "ok");
  assert.equal((await getVisitorRecord(kv, VID2))!.number, 2);
});

test("collection is refused without a current analytics consent (server-side)", async () => {
  const kv = setup();
  assert.equal((await visit(kv, T0, [ev("abcdefgh", "page_view")])).status, "consent_required");   // never consented
  assert.equal(kv.keys().length, 0);
  await recordConsent(kv, { vid: VID, analytics: false, personalization: true, location: false, src: "center", now: T0 });
  assert.equal((await visit(kv, T0, [ev("abcdefgh", "page_view")])).status, "consent_required");   // personalization only
  assert.equal(kv.keys().some((k) => k.includes(":ev") || k.startsWith("ai:s:")), false);
});

test("visitor + session tracking: first vs returning, landing, source, utm, duration, exit page, live", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  const ctx = { lang: "en-IN", tz: "Asia/Kolkata", scr: "1080x2400", ref: "l.instagram.com", utm: { source: "instagram", campaign: "diwali" }, tp: 5 };
  assert.deepEqual(await visit(kv, T0, [ev("e0000001", "page_view", { p: "/services/website-development" })], { ctx }), { status: "ok", accepted: 1, duplicates: 0 });
  await visit(kv, T0 + 40_000, [ev("e0000002", "pricing_view", { p: "/services/website-development", k: "website-development" })]);
  await visit(kv, T0 + 40_000 + 20 * 60_000, [ev("e0000003", "page_view", { p: "/" })]);          // 20-min gap → capped at 300 s
  let r = (await getVisitorRecord(kv, VID))!;
  assert.equal(r.observed.sessions, 1); assert.equal(r.observed.returning, false);
  const s = r.observed.sessionList[0];
  assert.equal(s.landing, "/services/website-development"); assert.equal(s.source, "Instagram");
  assert.deepEqual(s.utm, { source: "instagram", campaign: "diwali" });
  assert.equal(s.exitPage, "/"); assert.equal(s.pageViews, 2); assert.equal(s.events, 3);
  assert.equal(s.activeSeconds, 40 + 300);
  assert.deepEqual([r.observed.device, r.observed.os, r.observed.browser], ["Mobile", "Android", "Chrome"]);
  assert.deepEqual([r.observed.language, r.observed.timezone, r.observed.screen, r.observed.firstLanding], ["en-IN", "Asia/Kolkata", "1080x2400", "/services/website-development"]);
  // second session → returning
  await visit(kv, T0 + 3 * 86_400_000, [ev("e0000004", "page_view")], { sid: SID2 });
  r = (await getVisitorRecord(kv, VID))!;
  assert.equal(r.observed.sessions, 2); assert.equal(r.observed.returning, true);
  const daily = new Map<string, string>(); const h = kv.data.get(K.day("2026-12-10"))!.v as Map<string, string>; h.forEach((v, k) => daily.set(k, v));
  assert.equal(daily.get("sessions"), "1"); assert.equal(daily.get("new"), "1"); assert.equal(daily.get("pg:/services/website-development"), "1");
});

test("event tracking stores validated events newest-first with server timestamps; heartbeat is activity only", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view"), ev("e0000002", "service_view", { k: "video-editing", p: "/services/video-editing" }), ev("e0000003", "faq_expand", { k: "pricing-q1" })]);
  await visit(kv, T0 + 30_000, [{ id: "hb000001", n: "heartbeat", p: "/" }]);
  const r = (await getVisitorRecord(kv, VID))!;
  assert.deepEqual(r.observed.events.map((e: any) => e.n), ["faq_expand", "service_view", "page_view"]);
  assert.equal(r.observed.events[1].k, "video-editing"); assert.equal(r.observed.events[0].t, T0);
  assert.equal(r.observed.sessionList[0].events, 3);                       // heartbeat not counted as an event
  assert.equal(r.observed.sessionList[0].last, T0 + 30_000);
  const raw = JSON.stringify([...kv.data.values()].map((e) => e.v instanceof Map ? [...e.v] : e.v));
  assert.equal(/Mozilla|Chrome\/126|Pixel/.test(raw), false);              // raw user agent never stored
});

test("duplicate events are stored once (same batch and retry)", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  const a = await visit(kv, T0, [ev("dup00001", "page_view"), ev("dup00001", "page_view"), ev("dup00002", "pricing_view")]);
  assert.deepEqual(a, { status: "ok", accepted: 2, duplicates: 1 });
  const b = await visit(kv, T0 + 1000, [ev("dup00001", "page_view"), ev("dup00002", "pricing_view")]);   // network retry
  assert.deepEqual(b, { status: "ok", accepted: 0, duplicates: 2 });
  const r = (await getVisitorRecord(kv, VID))!;
  assert.equal(r.observed.events.length, 2);
  const day = kv.data.get(K.day("2026-12-10"))!.v as Map<string, string>;
  assert.equal(day.get("pv"), "1");                                        // aggregates not double counted
});

test("session ownership: another visitor cannot write into an existing session", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await recordConsent(kv, { vid: VID2, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view")]);
  assert.equal((await visit(kv, T0 + 1, [ev("e0000009", "page_view")], { vid: VID2 })).status, "rejected");
  assert.equal((await getVisitorRecord(kv, VID2))!.observed.events.length, 0);
});

test("abuse limits: events per session, sessions per day, events per day, global cap", async () => {
  let kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  let last: any;
  for (let i = 0; i < 21; i++) last = await visit(kv, T0 + i, Array.from({ length: 20 }, (_, j) => ev(`s${i}e${j}`.padEnd(8, "x"), "page_view")));
  assert.equal(last.status, "limited");                                    // 400/session reached
  kv = setup(); await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  const results: string[] = [];
  for (let i = 0; i < 22; i++) results.push((await visit(kv, T0 + i, [ev(`ses${i}xxxxx`, "page_view")], { sid: (i.toString(16).padStart(2, "0")).repeat(12) })).status);
  assert.equal(results.filter((s) => s === "ok").length, LIMITS.SESSIONS_PER_VISITOR_PER_DAY);
  assert.equal(results[21], "limited");
  kv = setup(); await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  const v = ok<any>(validateCollect({ vid: VID, sid: SID, events: [ev("e0000001", "page_view")] }));
  assert.equal((await collect(kv, { ...v, ua: UA, geo, ownHosts: [], now: T0, maxEventsPerDay: 0 })).status, "limited");
  // new-visitor daily cap
  kv = setup();
  assert.equal((await recordConsent(kv, { vid: VID, ...consentAll, now: T0, maxNewPerDay: 1 })).status, "ok");
  assert.equal((await recordConsent(kv, { vid: VID2, ...consentAll, now: T0, maxNewPerDay: 1 })).status, "capacity");
  assert.equal(await getVisitorRecord(kv, VID2), null);
});

test("every key has a TTL (nothing persists forever)", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view"), ev("e0000002", "enquiry_submit")]);
  await saveProfile(kv, VID, { name: "Asha", email: "a@x.com" }, T0);
  for (const k of kv.keys()) if (k !== K.idx && k !== K.live && k !== K.seq) assert.notEqual(kv.ttl(k), null, `${k} has no TTL`);
});

test("location consent: state/city only while 'location' is on; withdrawing removes them", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, analytics: true, personalization: false, location: false, src: "banner", now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view")]);
  let o = (await getVisitorRecord(kv, VID))!.observed;
  assert.equal(o.country, "IN"); assert.equal(o.region, undefined); assert.equal(o.city, undefined);
  await recordConsent(kv, { vid: VID, analytics: true, personalization: false, location: true, src: "center", now: T0 + 1 });
  await visit(kv, T0 + 2, [ev("e0000002", "page_view")]);
  o = (await getVisitorRecord(kv, VID))!.observed;
  assert.equal(o.region, "AS"); assert.equal(o.city, "Guwahati");
  await recordConsent(kv, { vid: VID, analytics: true, personalization: false, location: false, src: "center", now: T0 + 3 });
  o = (await getVisitorRecord(kv, VID))!.observed;
  assert.equal(o.region, undefined); assert.equal(o.city, undefined); assert.equal(o.country, "IN");
  // location can't be on without analytics
  await recordConsent(kv, { vid: VID2, analytics: false, personalization: true, location: true, src: "center", now: T0 });
  assert.equal((await getVisitorRecord(kv, VID2))!.consent.current!.l, false);
});

test("withdrawing analytics deletes behavioural data and identifiers but keeps the voluntary profile and consent proof", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view")]);
  await saveProfile(kv, VID, { role: "student", name: "Asha" }, T0);
  await kv.exec([["HSET", K.crm(VID), "status", "warm", "notes", "keen"]]);
  const res = await recordConsent(kv, { vid: VID, analytics: false, personalization: true, location: false, src: "center", now: T0 + 5000 });
  assert.equal(res.status, "ok");
  assert.equal(kv.keys().filter((k) => k.startsWith("ai:s:")).length, 0);          // session + seen sets gone
  assert.deepEqual(await listLive(kv, T0 + 5000), []);
  for (const k of [K.obs(VID), K.ev(VID), K.sess(VID), K.crm(VID)]) assert.equal(kv.keys().includes(k), false, k);
  const r = (await getVisitorRecord(kv, VID))!;
  assert.equal((r.voluntary as any).name, "Asha");
  assert.equal(r.consent.history.length, 2);
  assert.equal((await visit(kv, T0 + 6000, [ev("e0000005", "page_view")])).status, "consent_required");   // collection stops
});

test("withdrawing personalization deletes the voluntary profile and contact index", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await saveProfile(kv, VID, { email: "asha@example.com", whatsapp: "9876543210", budget: "10k_25k" }, T0);
  const eh = contactHash("email:asha@example.com")!;
  assert.deepEqual((await kv.exec([["SMEMBERS", K.contact(eh)]]))[0], [VID]);
  await recordConsent(kv, { vid: VID, analytics: true, personalization: false, location: true, src: "center", now: T0 + 1 });
  assert.equal((await getVisitorRecord(kv, VID))!.voluntary, null);
  assert.equal(kv.keys().some((k) => k.startsWith("ai:cx:")), false);
  assert.equal((await saveProfile(kv, VID, { name: "X" }, T0 + 2)).status, "consent_required");
});

test("erasure removes every key, index entry and identifier; only an unlinkable receipt remains", async () => {
  const kv = setup();
  for (const vid of [VID, VID2]) await recordConsent(kv, { vid, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view"), ev("e0000002", "enquiry_submit")]);
  await visit(kv, T0, [ev("f0000001", "page_view")], { vid: VID2, sid: SID2 });
  await saveProfile(kv, VID, { name: "Asha", email: "asha@example.com" }, T0);
  await kv.exec([["HSET", K.crm(VID), "status", "hot"]]);
  assert.deepEqual(await eraseVisitor(kv, VID, T0 + 10), { erased: true });
  for (const k of kv.keys()) { assert.equal(k.includes(VID), false, `leftover key ${k}`); assert.equal(k.includes(SID), false, `leftover key ${k}`); }
  for (const idx of [K.idx, K.live, K.erasures]) {
    const members = (await kv.exec([["ZRANGE", idx, 0, -1]]))[0] as string[];
    assert.equal(members.includes(VID) || members.includes(SID), false, idx);
  }
  assert.equal(await getVisitorRecord(kv, VID), null);
  assert.equal((await kv.exec([["ZCARD", K.erasures]]))[0], 1);
  assert.ok((await getVisitorRecord(kv, VID2))!.observed.events.length === 1);         // other visitors untouched
  assert.deepEqual(await eraseVisitor(kv, VID, T0 + 20), { erased: true });            // idempotent
});

test("voluntary profile: validated, replace semantics, separated from observed + estimates; never confirmed", async () => {
  assert.equal(validateProfile({ budget: "1 crore" }).ok, false);
  assert.equal(validateProfile({ email: "not-an-email" }).ok, false);
  assert.equal(validateProfile({ whatsapp: "123" }).ok, false);
  assert.equal(validateProfile({ services: ["hacking"] }).ok, false);
  assert.equal(validateProfile({ name: "<img src=x onerror=alert(1)>Asha" }).ok && (validateProfile({ name: "<img src=x>Asha" }) as any).value.name.includes("<"), false);
  assert.equal((ok<any>(validateProfile({ whatsapp: "+91 98765-43210" }))).whatsapp, "919876543210");
  const kv = setup();
  assert.equal((await saveProfile(kv, VID, { name: "X" }, T0)).status, "consent_required");  // no consent record at all
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await saveProfile(kv, VID, ok<any>(validateProfile({ role: "student", services: ["video_editing", "video_editing", "ai_automation"], budget: "5k_10k", start: "just_exploring", name: "Asha" })), T0);
  await saveProfile(kv, VID, ok<any>(validateProfile({ role: "freelancer" })), T0 + 1);       // replaces, not merges
  const r = (await getVisitorRecord(kv, VID))!;
  assert.deepEqual({ role: (r.voluntary as any).role, budget: (r.voluntary as any).budget, name: (r.voluntary as any).name }, { role: "freelancer", budget: undefined, name: undefined });
  assert.equal("eh" in (r.voluntary as any) || "ph" in (r.voluntary as any), false);          // hashes never exposed
  assert.match(r.estimates.basis, /not a confirmed fact/);                                   // estimates are labelled as guesses...
  assert.equal(kv.keys().some((k) => /:est|estimate/.test(k)), false);                       // ...and never stored: derived on read
  assert.ok(r.observed && r.voluntary && "estimates" in r);                                  // three separate sections
  assert.equal((await saveProfile(kv, VID, {}, T0 + 2)).status, "cleared");
  assert.equal((await getVisitorRecord(kv, VID))!.voluntary, null);
});

test("live monitor: visible for 5 minutes of inactivity, then expires; lists are paginated", async () => {
  const kv = setup();
  await recordConsent(kv, { vid: VID, ...consentAll, now: T0 });
  await visit(kv, T0, [ev("e0000001", "page_view", { p: "/services/video-editing" })]);
  let live = await listLive(kv, T0 + 4 * 60_000);
  assert.equal(live.length, 1); assert.equal(live[0].page, "/services/video-editing"); assert.equal(live[0].device, "Mobile"); assert.equal(live[0].number, 1);
  assert.equal((await listLive(kv, T0 + 6 * 60_000)).length, 0);                                // not "online" forever
  const list = await listVisitors(kv, 10, 0);
  assert.equal(list.total, 1); assert.equal(list.visitors[0].vid, VID);
  assert.equal((await listVisitors(kv, 10, 5)).visitors.length, 0);
});
