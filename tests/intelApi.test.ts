import test from "node:test";
import assert from "node:assert/strict";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.VISITOR_HASH_SALT = "salt-api-test";
import { MemoryKv } from "./helpers/memoryKv.js";
import { setKv } from "../api/_lib/intelKv.js";
const { default: visit } = await import("../api/visit.js");
const { default: admin } = await import("../api/admin/[action].js");

const kv = new MemoryKv();
setKv(kv);
const ORIGIN = "https://nikhilpaharia.online";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1";
const VID = "c".repeat(32), SID = "3".repeat(24);

type Out = { status: number; body: any; headers: Record<string, string> };
function mkRes(out: Out): any {
  return { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
}
async function post(body: unknown, o: { ip?: string; origin?: string | null; ua?: string; method?: string } = {}): Promise<Out> {
  const out: Out = { status: 0, body: null, headers: {} };
  const headers: Record<string, string> = { host: "nikhilpaharia.online", "x-forwarded-for": o.ip ?? "10.0.0.1", "user-agent": o.ua ?? UA, "x-vercel-ip-country": "IN", "x-vercel-ip-country-region": "AS", "x-vercel-ip-city": "Guwahati" };
  if (o.origin !== null) headers.origin = o.origin ?? ORIGIN;
  await visit({ method: o.method ?? "POST", headers, body } as any, mkRes(out));
  return out;
}
async function adm(action: string, method: string, o: { body?: unknown; cookie?: string; origin?: string | null; query?: Record<string, string>; ip?: string } = {}): Promise<Out> {
  const out: Out = { status: 0, body: null, headers: {} };
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": o.ip ?? "5.5.5.5" };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.origin !== null) headers.origin = o.origin ?? "https://site.test";
  await admin({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, mkRes(out));
  return out;
}
const consent = (vid = VID, extra = {}) => ({ op: "consent", vid, analytics: true, personalization: true, location: false, src: "banner", ...extra });
const collectBody = (id: string, n = "page_view", extra = {}) => ({ op: "collect", vid: VID, sid: SID, events: [{ id, n, p: "/", ...extra }] });

test("public ops: origin, method, bots, size, unknown op, validation", async () => {
  assert.equal((await post(consent(), { origin: "https://evil.com", ip: "20.0.0.1" })).status, 403);
  assert.equal((await post(consent(), { origin: null, ip: "20.0.0.1" })).status, 403);
  assert.equal((await post(consent(), { method: "GET", ip: "20.0.0.1" })).status, 405);
  assert.equal((await post({ op: "drop-tables" }, { ip: "20.0.0.1" })).status, 400);
  assert.equal((await post({ op: "collect", vid: VID, sid: SID, events: [{ id: "x".repeat(8), n: "page_view", p: "/", pad: "y".repeat(9000) }] }, { ip: "20.0.0.1" })).status, 413);
  const bot = await post(consent(), { ua: "Googlebot/2.1", ip: "20.0.0.2" });
  assert.equal(bot.status, 202); assert.equal(kv.keys().length, 0);                          // bots store nothing
  assert.equal((await post({ op: "consent", vid: "short", analytics: true, personalization: true, location: false, src: "banner" }, { ip: "20.0.0.3" })).status, 400);
  assert.equal((await post({ op: "collect", vid: VID, sid: SID, events: [{ id: "bad", n: "x" }] }, { ip: "20.0.0.3" })).status, 400);
});

test("end to end: no consent → 403; consent → collect → profile → withdraw → erase", async () => {
  const ip = "30.0.0.1";
  assert.equal((await post(collectBody("e0000001"), { ip })).status, 403);
  assert.equal((await post(consent(), { ip })).status, 200);
  const c = await post(collectBody("e0000001"), { ip });
  assert.equal(c.status, 200); assert.equal(c.body.accepted, 1);
  assert.equal((await post(collectBody("e0000001"), { ip })).body.duplicates, 1);
  assert.equal((await post({ op: "profile", vid: VID, profile: { role: "student", email: "a@b.co" } }, { ip })).status, 200);
  assert.equal((await post({ op: "profile", vid: VID, profile: { budget: "free" } }, { ip })).status, 400);
  // no response ever echoes stored data
  assert.deepEqual(Object.keys(c.body).sort(), ["accepted", "duplicates", "ok", "rejected"]);
  // withdraw analytics → collection refused again
  await post(consent(VID, { analytics: false }), { ip });
  assert.equal((await post(collectBody("e0000002"), { ip })).status, 403);
  assert.equal(kv.keys().some((k) => k.startsWith("ai:s:") || k.endsWith(":ev")), false);
  // erase removes the rest
  assert.equal((await post({ op: "erase", vid: VID }, { ip })).status, 200);
  assert.equal(kv.keys().some((k) => k.includes(VID)), false);
  assert.equal((await post({ op: "erase", vid: "d".repeat(32) }, { ip })).status, 200);       // unknown id: same answer
});

test("rate limits: consent/erase flood from one IP is throttled", async () => {
  const codes: number[] = [];
  for (let i = 0; i < 12; i++) codes.push((await post(consent(String(i).padStart(2, "0").repeat(16)), { ip: "40.0.0.1" })).status);
  assert.equal(codes.filter((c) => c === 429).length, 2);
  const erases: number[] = [];
  for (let i = 0; i < 7; i++) erases.push((await post({ op: "erase", vid: VID }, { ip: "40.0.0.2" })).status);
  assert.deepEqual(erases, [200, 200, 200, 200, 200, 429, 429]);                              // 5 per minute per IP
});

test("kill switch and missing storage fail closed", async () => {
  process.env.INTEL_ENABLED = "false";
  assert.equal((await post(consent(), { ip: "50.0.0.1" })).status, 204);
  delete process.env.INTEL_ENABLED;
  setKv(null); const saved = [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN]; delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN;
  assert.equal((await post(consent(), { ip: "50.0.0.2" })).status, 503);
  setKv(kv); if (saved[0]) process.env.UPSTASH_REDIS_REST_URL = saved[0]; if (saved[1]) process.env.UPSTASH_REDIS_REST_TOKEN = saved[1];
});

test("existing /api/visit behaviour is unchanged for requests without an op", async () => {
  assert.equal((await post({ path: "/" }, { origin: "https://evil.com", ip: "60.0.0.1" })).status, 403);
  assert.equal((await post({ path: "/" }, { ua: "Googlebot/2.1", ip: "60.0.0.1" })).status, 202);
  assert.equal((await post({ path: "/" }, { method: "GET", ip: "60.0.0.1" })).status, 405);
  process.env.VISITOR_NOTIFY_ENABLED = "false";
  assert.equal((await post({ path: "/" }, { ip: "60.0.0.2" })).status, 204);
  delete process.env.VISITOR_NOTIFY_ENABLED;
});

test("admin: every intel action requires the signed session; no public read exists", async () => {
  await post(consent("e".repeat(32)), { ip: "70.0.0.1" });
  await post({ op: "collect", vid: "e".repeat(32), sid: "4".repeat(24), events: [{ id: "e0000001", n: "page_view", p: "/" }] }, { ip: "70.0.0.1" });
  const targets: [string, string, any][] = [["intel-live", "GET", {}], ["intel-visitors", "GET", {}], ["intel-visitor", "GET", { query: { vid: "e".repeat(32) } }], ["intel-erase", "POST", { body: { vid: "e".repeat(32) } }]];
  for (const [a, m, o] of targets) {
    assert.equal((await adm(a, m, o)).status, 401, `${a} without cookie`);
    assert.equal((await adm(a, m, { ...o, cookie: "np_admin=forged.sig" })).status, 401, `${a} forged`);
  }
  // public endpoint must not be a read path
  for (const op of ["visitor", "list", "get", "export"]) assert.equal((await post({ op, vid: "e".repeat(32) }, { ip: "70.0.0.2" })).status, 400);
  const login = await adm("login", "POST", { body: { password: "correct-horse-battery" }, ip: "71.0.0.1" });
  const cookie = login.headers["set-cookie"].split(";")[0];
  const one = await adm("intel-visitor", "GET", { cookie, query: { vid: "e".repeat(32) } });
  assert.equal(one.status, 200); assert.equal(one.headers["cache-control"], "no-store");
  assert.ok(one.body.observed && "voluntary" in one.body && "estimates" in one.body);
  assert.equal(one.body.observed.events.length, 1);
  assert.equal((await adm("intel-visitor", "GET", { cookie, query: { vid: "nope" } })).status, 400);
  assert.equal((await adm("intel-visitor", "GET", { cookie, query: { vid: "f".repeat(32) } })).status, 404);
  assert.equal((await adm("intel-visitors", "GET", { cookie, query: { limit: "9999" } })).status, 200);
  assert.equal((await adm("intel-live", "GET", { cookie })).body.live.length, 1);
  assert.equal((await adm("intel-erase", "POST", { cookie, body: { vid: "e".repeat(32) }, origin: "https://evil.com" })).status, 403);   // CSRF
  assert.equal((await adm("intel-erase", "POST", { cookie, body: { vid: "bad" } })).status, 400);
  assert.equal((await adm("intel-erase", "POST", { cookie, body: { vid: "e".repeat(32) } })).body.erased, true);
  assert.equal((await adm("intel-visitor", "GET", { cookie, query: { vid: "e".repeat(32) } })).status, 404);
  assert.equal((await adm("intel-nonsense", "GET", { cookie })).status, 404);
});
