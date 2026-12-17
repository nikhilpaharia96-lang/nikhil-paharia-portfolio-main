import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const mk = await import("../api/_lib/osMarketing.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { createManualLead } = await import("../api/_lib/adminService.js");
const { validateCampaign, validateKb, matchesCampaign } = await import("../shared/marketing.js");

let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; query?: any } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `7.7.${++n}.1`, origin: "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}
const rpc = (name: string, args: unknown = {}) => {
  const out: any = {}; const res: any = { setHeader() {}, status(c: number) { out.s = c; return this; }, json(b: unknown) { out.b = b; return this; }, end() { return this; } };
  return handler({ method: "POST", query: { action: "mcp" }, headers: { host: "site.test", "x-forwarded-for": `8.8.${++n}.1`, authorization: `Bearer ${"t".repeat(40)}` }, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } } as any, res).then(() => {
    const r = out.b?.result; if (!r) return out.b; if (r.isError) return { error: r.content[0].text }; return JSON.parse(r.content[0].text);
  });
};

test("pure validation + attribution only by tag", () => {
  assert.equal(validateCampaign({ name: "x" }, true).ok, false);
  assert.equal(validateCampaign({ name: "Diwali reels", channel: "tiktok" }, true).ok, false);
  assert.equal(validateCampaign({ name: "Diwali reels", start: "2026-10-02", end: "2026-10-01" }, true).ok, false);
  assert.equal(validateCampaign({ name: "Diwali reels", spend: -1 }, true).ok, false);
  assert.equal(matchesCampaign("outreach/ig/Diwali", { sourceTag: "diwali" }), true);
  assert.equal(matchesCampaign("outreach/ig/diwali", { sourceTag: "" }), false);
  assert.equal(validateKb({ title: "Pricing", body: "" }, true).ok, false);
});

test("campaign ROI and conversion use real leads/payments; no tag → no attribution", async () => {
  setKv(new MemoryKv());
  const a = await createManualLead(getStore(), { name: "Promo One", phone: "9876500801", service: "website-development", budget: 20000, source: "ig-diwali" });
  await createManualLead(getStore(), { name: "Promo Two", phone: "9876500802", service: "video-editing", budget: 3000, source: "ig-diwali" });
  const full = (await getStore().get(a.id))!; full.paymentStatus = "paid"; full.payments.push({ id: "p", milestone: "token", amount: 5000, method: "manual", at: new Date().toISOString() } as any);
  await getStore().save(full);
  const c = await mk.createCampaign({ name: "Diwali reels", channel: "instagram", spend: 2000, sourceTag: "ig-diwali" });
  await mk.createCampaign({ name: "Untracked flyer", spend: 500 });
  const r = await mk.campaignReport();
  const row = r.campaigns.find((x) => x.id === c.id)!;
  assert.equal(row.leads, 2); assert.equal(row.customers, 1); assert.equal(row.revenue, 5000);
  assert.equal(row.costPerLead, 1000); assert.equal(row.roiPercent, 150);
  const un = r.campaigns.find((x) => x.name === "Untracked flyer")!;
  assert.equal(un.leads, 0); assert.equal(un.tracked, false); assert.equal(r.untracked, 1);
  const cv = await mk.conversionReport();
  assert.ok(cv.bySource.some((s) => s.key === "ig-diwali" && s.leads === 2 && s.customers === 1 && s.conversionPercent === 50));
  assert.ok((await mk.revenueAnalytics()).totalRevenue >= 5000);
  await assert.rejects(() => mk.updateCampaign(c.id, { start: "2026-12-10", end: "2026-12-01" }));
});

test("knowledge base: save, search, edit, delete; search never returns unrelated notes", async () => {
  setKv(new MemoryKv());
  const a = await mk.saveKb({ title: "Website pricing rule", body: "Always take 30% advance before starting.", tags: "pricing, rules" });
  await mk.saveKb({ title: "Reel style", body: "Use warm colour grade for restaurants." });
  assert.equal((await mk.searchKb("advance")).length, 1);
  assert.equal((await mk.searchKb("pricing"))[0].id, a.id);
  assert.equal((await mk.searchKb("zebra")).length, 0);
  await assert.rejects(() => mk.searchKb("a"));
  const e = await mk.saveKb({ id: a.id, body: "Take 40% advance." });
  assert.equal(e.title, "Website pricing rule"); assert.equal((await mk.searchKb("40%")).length, 1);
  await mk.deleteKb(a.id); assert.equal((await mk.listKb()).length, 1);
});

test("HTTP + MCP: auth required, campaign CRUD, analytics, kb, settings", async () => {
  setKv(new MemoryKv());
  assert.equal((await call("os-campaigns", "GET")).status, 401);
  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
  const cid = (await call("os-campaign", "POST", { cookie, body: { op: "create", name: "Google ads", channel: "google", spend: 3000, sourceTag: "gads" } })).body.campaign.id;
  assert.equal((await call("os-campaign", "POST", { cookie, body: { op: "create", name: "" } })).status, 400);
  assert.equal((await call("os-campaign", "POST", { cookie, body: { op: "update", id: cid, status: "running" } })).body.campaign.status, "running");
  assert.equal((await call("os-campaigns", "GET", { cookie })).body.campaigns.length, 1);
  assert.ok((await call("os-analytics", "GET", { cookie })).body.conversion);
  assert.equal((await call("os-kbnote", "POST", { cookie, body: { op: "save", title: "Script", body: "Hello" } })).status, 200);
  assert.equal((await call("os-kb", "GET", { cookie })).body.entries.length, 1);
  assert.equal((await call("os-campaign", "POST", { cookie, body: { op: "delete", id: cid } })).status, 200);

  const m = await rpc("create_campaign", { name: "WhatsApp broadcast", channel: "whatsapp", spend_inr: 400, source_tag: "wa-bc" });
  assert.equal((await rpc("update_campaign", { id: m.id, status: "done" })).status, "done");
  assert.equal((await rpc("get_campaign_report")).campaigns.length, 1);
  assert.equal((await rpc("create_campaign", { name: "Bad", channel: "pigeon" })).error !== undefined, true);
  await rpc("add_knowledge", { title: "Refund rule", body: "No refund after kickoff.", tags: ["policy"] });
  assert.equal((await rpc("search_knowledge_base", { query: "refund" })).results.length, 1);
  assert.equal((await rpc("search_knowledge_base", { query: "nothingmatches" })).results.length, 0);
  assert.ok((await rpc("get_conversion_report")).bySource);
  assert.ok((await rpc("get_revenue_analytics")).monthly);
  assert.ok((await rpc("get_business_settings")).services.length >= 5);
});
