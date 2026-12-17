import test from "node:test";
import assert from "node:assert/strict";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.VISITOR_HASH_SALT = "ops-salt";
import { MemoryKv } from "./helpers/memoryKv.js";
import { setKv } from "../api/_lib/intelKv.js";
import { collect, K, recordConsent, saveProfile } from "../api/_lib/intelStore.js";
import { accessData, exportLeadsCsv, getSummary, listDsr, listLeads, resolveDsr, resolveRange, submitDsr, updateCrm, validateCrm, validateDsr } from "../api/_lib/intelOps.js";
import { validateCollect } from "../shared/intel.js";
import { csvCell, scoreLead } from "../shared/intelLeads.js";
const { default: visit } = await import("../api/visit.js");
const { default: admin } = await import("../api/admin/[action].js");

const T0 = Date.UTC(2026, 11, 10, 6, 0, 0), DAY = 86_400_000;
const UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36";
const ALL = { analytics: true, personalization: true, location: true, src: "banner" as const };
const A = "a".repeat(32), B = "b".repeat(32), C = "c".repeat(32);
let n = 0;
const ev = (nm: string, extra: Record<string, unknown> = {}) => ({ id: `ev${(++n).toString().padStart(8, "0")}`, n: nm, p: "/", ...extra });
async function go(kv: MemoryKv, vid: string, sid: string, now: number, events: any[], geo = { country: "IN", region: "AS", city: "Guwahati" }, ctx: any = { ref: "l.instagram.com" }) {
  kv.clock = () => now;
  const v: any = validateCollect({ vid, sid, ctx, events });
  assert.ok(v.ok, JSON.stringify(v));
  return collect(kv, { ...v.value, ua: UA, geo, ownHosts: [], now });
}
const sid = (c: string) => c.repeat(24);
async function world() {
  const kv = new MemoryKv(); kv.clock = () => T0;
  await recordConsent(kv, { vid: A, ...ALL, now: T0 - DAY });
  await recordConsent(kv, { vid: B, analytics: true, personalization: false, location: false, src: "banner", now: T0 });
  await go(kv, A, sid("1"), T0 - DAY, [ev("page_view", { p: "/services/website-development" }), ev("service_view", { k: "website-development", p: "/services/website-development" }), ev("pricing_view", { k: "website-development" }), ev("enquiry_submit", { k: "website-development" })]);
  await go(kv, B, sid("2"), T0, [ev("page_view"), ev("service_view", { k: "video-editing", p: "/services/video-editing" })], { country: "IN", region: "AS", city: "Guwahati" }, { utm: { source: "google" } });
  return kv;
}

test("summary: totals, unique visitors, conversion, breakdowns; state/city only from visitors who allowed location", async () => {
  const kv = await world();
  const r: any = resolveRange({ range: "7d" }, T0);
  const s = await getSummary(kv, r, T0);
  assert.equal(s.range.days, 7);
  assert.deepEqual([s.totals.visits, s.totals.uniqueVisitors, s.totals.enquiries, s.totals.convertedSessions, s.totals.conversionRatePct], [2, 2, 1, 1, 50]);
  assert.equal(s.totals.enquiriesPer100Visitors, 50); assert.equal(s.totals.pageViews, 2);
  assert.deepEqual(s.services.map((x) => x.key).sort(), ["video-editing", "website-development"]);
  assert.deepEqual(s.sources.map((x) => x.key).sort(), ["Google", "Instagram"]);
  assert.deepEqual(s.regions, [{ key: "IN-AS", count: 1 }]);                       // only visitor A allowed location
  assert.deepEqual(s.cities, [{ key: "Guwahati", count: 1 }]);
  assert.deepEqual(s.countries, [{ key: "IN", count: 2 }]);
  assert.equal(s.landing.find((l) => l.page === "/services/website-development")!.conversionPct, 100);
  assert.equal(s.series.length, 7); assert.equal(s.series.at(-1)!.visits, 1);
  assert.deepEqual(s.interestMix.map((m) => m.category).sort(), ["video_editing", "website_development"]);
  assert.ok(s.notes.length >= 3);
  const today = await getSummary(kv, resolveRange({ range: "today" }, T0) as any, T0);
  assert.equal(today.totals.visits, 1);
  assert.equal((await getSummary(kv, { from: "2026-01-01", to: "2026-01-02" }, T0)).totals.visits, 0);   // empty period is zeros, not an error
  assert.ok(s.totals.live >= 0);
});

test("date ranges: presets, custom, and rejection of bad / huge / future ranges", () => {
  assert.deepEqual(resolveRange({ range: "30d" }, T0), { from: "2026-11-11", to: "2026-12-10" });
  assert.deepEqual(resolveRange({ range: "custom", from: "2026-12-01", to: "2026-12-05" }, T0), { from: "2026-12-01", to: "2026-12-05" });
  for (const bad of [{ range: "custom", from: "2026-12-05", to: "2026-12-01" }, { range: "custom", from: "x", to: "y" }, { range: "custom", from: "2026-12-01", to: "2027-01-01" },
    { range: "custom", from: "2026-01-01", to: "2026-12-01" }, { range: "custom", from: "2025-01-01", to: "2025-01-05" }, { range: "forever" }]) assert.ok("error" in (resolveRange(bad as any, T0) as any), JSON.stringify(bad));
});

test("lead scoring follows the spec's rules and categories; voluntary points are labelled", () => {
  const e = (nm: string, k?: string): any => ({ i: nm + k, t: 1, s: "s", n: nm, p: "/", k });
  assert.equal(scoreLead({ events: [e("service_view", "video-editing")], sessions: 1 }).score, 10);
  assert.equal(scoreLead({ events: [e("service_view", "video-editing"), e("pricing_view", "video-editing")], sessions: 1 }).score, 25);
  const hot = scoreLead({ events: [e("service_view", "website-development"), e("pricing_view", "website-development"), e("project_open", "xarena"), e("project_open", "creatorhub"), e("contact_click", "whatsapp")], sessions: 1 });
  assert.deepEqual([hot.score, hot.category, hot.stage], [65, "Hot", "Anonymous"]);
  assert.equal(scoreLead({ events: [e("enquiry_submit")], sessions: 1 }).score, 50);
  assert.equal(scoreLead({ events: [], sessions: 1 }).category, "Cold");
  const v = scoreLead({ events: [e("service_view", "video-editing")], sessions: 3, voluntary: { budget: "50k_plus", start: "immediately", email: "a@b.co" } });
  assert.deepEqual(v.parts.filter((p) => p.source === "voluntary").map((p) => p.points), [10, 10, 10]); assert.equal(v.stage, "Identified");
  assert.equal(scoreLead({ events: [], sessions: 1, status: "converted" }).category, "Converted");
  assert.equal(scoreLead({ events: [], sessions: 1, status: "contacted" }).stage, "Contacted");
  assert.equal(v.parts.reduce((a, p) => a + p.points, 0), v.score);
  assert.equal(scoreLead({ events: [e("heartbeat")], sessions: 1 }).score, 0);
});

test("lead list + CRM: notes, status, follow-up; withdrawn visitors cannot be annotated and disappear", async () => {
  const kv = await world();
  await go(kv, A, sid("1"), T0, [ev("contact_click", { k: "whatsapp" })]);
  await saveProfile(kv, A, { name: "Asha", email: "asha@example.com", budget: "50k_plus", start: "immediately" }, T0);
  let leads: any[] = await listLeads(kv, { limit: 50, now: T0, withContact: true });
  const a = leads.find((l) => l.vid === A);
  assert.equal(a.category, "Hot"); assert.equal(a.stage, "Identified"); assert.ok(a.parts.some((p: any) => p.source === "voluntary"));
  assert.equal(a.contact.email, "asha@example.com"); assert.equal(a.estimatedIntent.label.length > 0, true);
  assert.equal(await updateCrm(kv, A, { status: "contacted", notes: "Called on Mon", followUp: "2026-12-09" }, T0), "ok");
  leads = await listLeads(kv, { limit: 50, now: T0, withContact: true });
  const a2 = leads.find((l) => l.vid === A);
  assert.deepEqual([a2.stage, a2.status, a2.followUp, a2.followUpDue], ["Contacted", "contacted", "2026-12-09", true]);
  await updateCrm(kv, A, { status: "converted" }, T0);
  assert.equal((await listLeads(kv, { limit: 50, now: T0, withContact: true })).find((l) => l.vid === A).category, "Converted");
  assert.equal(await updateCrm(kv, "d".repeat(32), { status: "contacted" }, T0), "not_found");
  await recordConsent(kv, { vid: A, analytics: false, personalization: false, location: false, src: "center", now: T0 + 1 });
  assert.equal(await updateCrm(kv, A, { notes: "x" }, T0), "no_consent");
  assert.equal((await listLeads(kv, { limit: 50, now: T0, withContact: true })).some((l) => l.vid === A), false);
  assert.equal(kv.keys().includes(K.crm(A)), false);
  assert.ok(validateCrm({ status: "hacked" }).ok === false && validateCrm({ notes: "x".repeat(2001) }).ok === false && validateCrm({ followUp: "tomorrow" }).ok === false && validateCrm({}).ok === false);
  assert.deepEqual(validateCrm({ followUp: "" }), { ok: true, value: { followUp: null } });
});

test("CSV export: only permitted data, labelled estimates, no formula injection", async () => {
  const kv = await world();
  await go(kv, A, sid("1"), T0, [ev("contact_click", { k: "email" })]);
  await saveProfile(kv, A, { name: "=HYPERLINK(\"http://evil\")", email: "asha@example.com", whatsapp: "919876543210" }, T0);
  await go(kv, B, sid("2"), T0, [ev("quote_click", { k: "video-editing" })]);
  const csv = await exportLeadsCsv(kv, T0);
  const lines = csv.trim().split("\r\n");
  assert.match(lines[0], /estimated_intent \(guess\)/);
  assert.ok(csv.includes("asha@example.com") && csv.includes("919876543210"));
  assert.ok(!csv.includes("\n=HYPERLINK") && csv.includes("\"'=HYPERLINK"));                 // formula neutralised
  const bRow = lines.find((l) => l.startsWith("#2"))!;                                          // B: analytics only → no contact columns, no location
  assert.ok(bRow && bRow.endsWith(",,,,,,,") === false && !/@/.test(bRow));
  assert.equal(csvCell("=1+1"), "'=1+1"); assert.equal(csvCell("a,b"), '"a,b"'); assert.equal(csvCell('say "hi"'), '"say ""hi"""'); assert.equal(csvCell("@x"), "'@x");
  assert.ok(!/notes|Called/i.test(csv));                                                        // internal notes never exported
});

test("visitor rights: access returns only their own data (no internal ids); requests are validated, matched by contact hash, minimised on close", async () => {
  const kv = await world();
  await saveProfile(kv, A, { name: "Asha", email: "asha@example.com" }, T0);
  await updateCrm(kv, A, { notes: "keen buyer" }, T0);
  const mine: any = await accessData(kv, A);
  assert.equal(mine.provided_by_you.name, "Asha"); assert.match(mine.note, /not facts/); assert.equal(mine.internal_followup.notes, "keen buyer");
  assert.ok(!JSON.stringify(mine).includes(sid("1")) && !JSON.stringify(mine).includes(B));
  assert.equal(await accessData(kv, C), null);
  assert.equal(validateDsr({ kind: "x", email: "a@b.co" }).ok, false);
  assert.equal(validateDsr({ kind: "deletion" }).ok, false);
  assert.equal(validateDsr({ kind: "deletion", email: "bad" }).ok, false);
  const ok: any = validateDsr({ kind: "deletion", email: "Asha@Example.com", message: "<b>please</b> delete" });
  assert.deepEqual([ok.value.email, ok.value.message], ["asha@example.com", "bplease/b delete"]);
  assert.equal(await submitDsr(kv, ok.value, T0), "ok");
  const list: any[] = await listDsr(kv);
  assert.equal(list.length, 1); assert.deepEqual(list[0].matchedVisitors, [A]);               // admin sees who it probably is, then verifies by replying
  assert.equal(await resolveDsr(kv, "nope", T0), false);
  assert.equal(await resolveDsr(kv, list[0].id, T0), true);
  const after: any[] = await listDsr(kv);
  assert.deepEqual([after[0].status, after[0].email, after[0].message], ["done", undefined, ""]);   // contact details dropped once handled
  assert.equal(await submitDsr(kv, ok.value, T0, 1), "full");                                    // queue is bounded
});

/* ───────────── HTTP-level security for every new surface ───────────── */
type Out = { status: number; body: any; headers: Record<string, string>; text?: string };
function mkRes(o: Out): any { return { setHeader: (k: string, v: string) => (o.headers[k.toLowerCase()] = v), status(c: number) { o.status = c; return this; }, json(b: unknown) { o.body = b; return this; }, send(t: string) { o.text = t; return this; }, end() { return this; } }; }
async function adm(action: string, method: string, x: { body?: unknown; cookie?: string; origin?: string | null; query?: Record<string, string>; ip?: string } = {}): Promise<Out> {
  const o: Out = { status: 0, body: null, headers: {} };
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": x.ip ?? "5.5.5.5" };
  if (x.cookie) headers.cookie = x.cookie;
  if (x.origin !== null) headers.origin = x.origin ?? "https://site.test";
  await admin({ method, query: { action, ...(x.query ?? {}) }, headers, body: x.body } as any, mkRes(o));
  return o;
}
async function pub(body: unknown, ip: string): Promise<Out> {
  const o: Out = { status: 0, body: null, headers: {} };
  await visit({ method: "POST", headers: { host: "nikhilpaharia.online", origin: "https://nikhilpaharia.online", "x-forwarded-for": ip, "user-agent": UA }, body } as any, mkRes(o));
  return o;
}

test("HTTP: every admin intelligence action needs the signed session; state-changing ones also need same-origin", async (t) => {
  const kv = await world(); setKv(kv);
  // Handlers read the real clock; pin it next to the fixture date so this test never goes stale.
  const realNow = Date.now; Date.now = () => T0 + 3_600_000; t.after(() => { Date.now = realNow; });
  const actions: [string, string, any][] = [["intel-summary", "GET", {}], ["intel-leads", "GET", {}], ["intel-leads-export", "GET", {}], ["intel-dsr", "GET", {}],
    ["intel-lead-update", "POST", { body: { vid: A, status: "contacted" } }], ["intel-dsr-resolve", "POST", { body: { id: "0".repeat(16) } }]];
  for (const [a, m, o] of actions) {
    assert.equal((await adm(a, m, o)).status, 401, `${a}: no cookie`);
    assert.equal((await adm(a, m, { ...o, cookie: "np_admin=forged.sig" })).status, 401, `${a}: forged cookie`);
  }
  const cookie = (await adm("login", "POST", { body: { password: "correct-horse-battery" }, ip: "71.0.0.1" })).headers["set-cookie"].split(";")[0];
  const s = await adm("intel-summary", "GET", { cookie, query: { range: "7d" } });
  assert.equal(s.status, 200); assert.equal(s.headers["cache-control"], "no-store"); assert.equal(s.body.totals.visits, 2);
  assert.equal((await adm("intel-summary", "GET", { cookie, query: { range: "custom", from: "2020-01-01", to: "2026-12-01" } })).status, 400);
  const csv = await adm("intel-leads-export", "GET", { cookie });
  assert.equal(csv.status, 200); assert.match(csv.headers["content-type"], /text\/csv/); assert.match(csv.headers["content-disposition"], /attachment/); assert.equal(csv.headers["cache-control"], "no-store");
  assert.equal((await adm("intel-leads", "GET", { cookie, query: { limit: "100000" } })).status, 200);
  for (const [a, body] of [["intel-lead-update", { vid: A, status: "contacted" }], ["intel-dsr-resolve", { id: "0".repeat(16) }]] as const) assert.equal((await adm(a, "POST", { cookie, body, origin: "https://evil.com" })).status, 403, `${a} CSRF`);
  assert.equal((await adm("intel-lead-update", "POST", { cookie, body: { vid: "bad", status: "contacted" } })).status, 400);
  assert.equal((await adm("intel-lead-update", "POST", { cookie, body: { vid: A, status: "wizard" } })).status, 400);
  assert.equal((await adm("intel-lead-update", "POST", { cookie, body: { vid: A, status: "contacted", notes: "Spoke today" } })).status, 200);
  assert.equal((await adm("intel-lead-update", "POST", { cookie, body: { vid: C, status: "contacted" } })).status, 404);
  assert.equal((await adm("intel-dsr-resolve", "POST", { cookie, body: { id: "zz" } })).status, 404);
  assert.equal((await adm("intel-summary", "POST", { cookie })).status, 404);                       // wrong method is not served
});

test("HTTP: public 'access' answers only to the secret id and is rate-limited; 'dsr' validates and is capped; nothing else is readable", async () => {
  const kv = await world(); setKv(kv);
  const ok = await pub({ op: "access", vid: A }, "81.0.0.1");
  assert.equal(ok.status, 200); assert.equal(ok.headers["cache-control"], "no-store"); assert.ok(ok.body.data.consent && ok.body.data.observed);
  assert.equal((await pub({ op: "access", vid: C }, "81.0.0.2")).status, 404);
  assert.equal((await pub({ op: "access", vid: "short" }, "81.0.0.3")).status, 400);
  assert.equal((await pub({ op: "access" }, "81.0.0.3")).status, 400);
  const codes: number[] = []; for (let i = 0; i < 7; i++) codes.push((await pub({ op: "access", vid: C }, "81.0.0.4")).status);
  assert.deepEqual(codes.map((c) => c === 429), [false, false, false, false, false, true, true]);   // 5 per minute per IP
  assert.equal((await pub({ op: "dsr", kind: "deletion", email: "a@b.co", message: "bye" }, "82.0.0.1")).status, 200);
  assert.equal((await pub({ op: "dsr", kind: "weird", email: "a@b.co" }, "82.0.0.2")).status, 400);
  assert.equal((await pub({ op: "dsr", kind: "access" }, "82.0.0.3")).status, 400);
  assert.equal((await listDsr(kv)).length, 1);
  for (const op of ["leads", "summary", "visitors", "list", "export"]) assert.equal((await pub({ op, vid: A }, "83.0.0.1")).status, 400);
});
