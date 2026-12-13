import test from "node:test";
import assert from "node:assert/strict";
process.env.VISITOR_HASH_SALT = "sec-salt";
import { MemoryKv } from "./helpers/memoryKv.js";
import { setKv } from "../api/_lib/intelKv.js";
import { collect, getVisitorRecord, K, recordConsent, saveProfile } from "../api/_lib/intelStore.js";
import { getSummary, listLeads, resolveRange, submitDsr } from "../api/_lib/intelOps.js";
import { computeEstimates } from "../shared/intelScoring.js";
import { validateCollect, validateProfile } from "../shared/intel.js";
const { default: visit } = await import("../api/visit.js");

const T0 = Date.UTC(2026, 11, 10, 6, 0, 0);
const VID = "a".repeat(32), SID = "1".repeat(24);
const UA = "Mozilla/5.0 (Linux; Android 14) Chrome/126.0 Mobile Safari/537.36";
const POISON = ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf", "prototype"];

test("poisoned keys (constructor, __proto__, …) cannot crash scoring, the admin profile, the lead list or the summary", async () => {
  const kv = new MemoryKv(); kv.clock = () => T0;
  await recordConsent(kv, { vid: VID, analytics: true, personalization: false, location: false, src: "banner", now: T0 });
  let i = 0;
  const events = POISON.flatMap((k) => ["project_open", "project_view", "faq_expand", "cta_click", "contact_click", "outbound_click"].map((n) => ({ id: `pz${(++i).toString().padStart(8, "0")}`, n, p: "/", k })));
  for (let o = 0; o < events.length; o += 20) {
    const v: any = validateCollect({ vid: VID, sid: SID, events: events.slice(o, o + 20) });
    assert.ok(v.ok);
    assert.equal((await collect(kv, { ...v.value, ua: UA, geo: {}, ownHosts: [], now: T0 + o })).status, "ok");
  }
  const rec: any = await getVisitorRecord(kv, VID);                                         // must not throw
  assert.ok(rec.estimates.interests.every((x: any) => x.score === 0));
  assert.equal(rec.estimates.intent.primary.id !== undefined, true);
  assert.ok(Array.isArray(await listLeads(kv, { limit: 10, now: T0, withContact: true })));
  const s = await getSummary(kv, resolveRange({ range: "today" }, T0) as any, T0);
  assert.ok(s.interestMix.length === 0);
  assert.doesNotThrow(() => computeEstimates({ events: events.map((e, n) => ({ i: String(n), t: n, s: "s", ...e })) as any }));
});

test("public op names cannot reach inherited object properties", async () => {
  const kv = new MemoryKv(); setKv(kv);
  for (const op of POISON) {
    const out: any = { status: 0, body: null };
    await visit({ method: "POST", headers: { host: "nikhilpaharia.online", origin: "https://nikhilpaharia.online", "x-forwarded-for": "9.9.9.9", "user-agent": UA }, body: { op, vid: VID } } as any,
      { setHeader() {}, status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } } as any);
    assert.equal(out.status, 400, `op=${op}`);
  }
  assert.equal(kv.keys().length, 0);
});

test("fuzz: random hostile bodies never cause a 5xx, a crash, or stored data", async () => {
  const kv = new MemoryKv(); setKv(kv);
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)];
  const junk = (): unknown => pick<() => unknown>([() => null, () => undefined, () => rnd() * 1e9, () => "x".repeat(Math.floor(rnd() * 300)), () => [], () => ({}), () => true,
    () => ({ __proto__: { polluted: 1 } }), () => JSON.parse('{"__proto__":{"polluted":1}}'), () => pick(POISON), () => [junk(), junk()], () => "💥<script>alert(1)</script>", () => "a".repeat(32), () => -1, () => NaN])();
  const ops = ["collect", "consent", "profile", "erase", "access", "dsr", "nope", ...POISON, 5 as any, null as any];
  const seen = new Set<number>();
  for (let n = 0; n < 400; n++) {
    const body: Record<string, unknown> = { op: pick(ops) };
    for (const k of ["vid", "sid", "events", "ctx", "analytics", "personalization", "location", "src", "profile", "kind", "email", "whatsapp", "message"]) if (rnd() < 0.6) body[k] = junk();
    const out: any = { status: 0 };
    await visit({ method: "POST", headers: { host: "nikhilpaharia.online", origin: "https://nikhilpaharia.online", "x-forwarded-for": `7.7.${n % 250}.${Math.floor(n / 250)}`, "user-agent": UA }, body } as any,
      { setHeader() {}, status(c: number) { out.status = c; return this; }, json() { return this; }, end() { return this; } } as any);
    seen.add(out.status);
    assert.ok(out.status >= 200 && out.status < 500, `status ${out.status} for ${JSON.stringify(body).slice(0, 120)}`);
  }
  assert.equal(({} as any).polluted, undefined);                                           // no prototype pollution
  assert.ok(seen.has(400));
});

test("validators reject or neutralise hostile input", () => {
  assert.equal(validateProfile({ name: "A".repeat(500) }).ok, true);
  assert.ok(((validateProfile({ name: "A".repeat(500) }) as any).value.name as string).length <= 80);
  assert.equal(validateProfile({ email: "a@b.co\r\nBcc: x@y.z" }).ok, false);              // header injection
  assert.equal(validateProfile({ __proto__: { role: "student" } } as any).ok, true);
  assert.equal(({} as any).role, undefined);
  assert.equal(validateProfile({ services: new Array(5000).fill("video_editing") }).ok, false);
  assert.equal(validateProfile("string" as any).ok, false);
  assert.equal(validateCollect({ vid: VID, sid: SID, events: "nope" } as any).ok, false);
});

test("retention: every personal-data key written by every code path has a TTL", async () => {
  const kv = new MemoryKv(); kv.clock = () => T0;
  await recordConsent(kv, { vid: VID, analytics: true, personalization: true, location: true, src: "banner", now: T0 });
  const v: any = validateCollect({ vid: VID, sid: SID, events: [{ id: "abcdefgh", n: "enquiry_submit", p: "/" }, { id: "abcdefgi", n: "heartbeat", p: "/" }] });
  await collect(kv, { ...v.value, ua: UA, geo: { country: "IN", region: "AS", city: "X" }, ownHosts: [], now: T0 });
  await saveProfile(kv, VID, { name: "A", email: "a@b.co", whatsapp: "919876543210" }, T0);
  await submitDsr(kv, { kind: "deletion", email: "a@b.co", message: "" }, T0);
  const exempt = new Set([K.idx, K.live, K.seq, K.erasures, "ai:dsr:q"]);                // indexes that are pruned by score, never hold content
  for (const k of kv.keys()) if (!exempt.has(k)) assert.notEqual(kv.ttl(k), null, `${k} has no TTL`);
  for (const k of kv.keys()) if (k.startsWith("ai:v:") && k.endsWith(":obs")) assert.ok(kv.ttl(k)! <= 90 * 86400);
  assert.ok(kv.ttl(K.prof(VID))! <= 365 * 86400); assert.ok(kv.ttl(K.consent(VID))! <= 400 * 86400);
});
