import test from "node:test";
import assert from "node:assert/strict";
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
const { default: handler } = await import("../api/admin/[action].js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { startBooking } = await import("../api/_lib/bookingService.js");

let n = 0;
function mcp(body: unknown, auth?: string, method = "POST") {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `9.9.${++n}.1` };
  if (auth) headers.authorization = auth;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action: "mcp" }, headers, body } as any, res).then(() => out);
}
const call = (name: string, args: unknown, auth?: string) => mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, auth);
const OWNER = `Bearer ${"t".repeat(40)}`;
const names = (r: any) => r.body.result.tools.map((t: any) => t.name);

test("MCP: initialize, notifications and tool listing by tier", async () => {
  const init = await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
  assert.equal(init.body.result.protocolVersion, "2025-03-26");
  assert.equal(init.body.result.serverInfo.name, "nikhil-paharia-portfolio");
  assert.equal((await mcp({ jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  assert.equal((await mcp({}, undefined, "GET")).status, 405);
  assert.equal((await mcp({}, undefined, "OPTIONS")).status, 204);
  const pub = names(await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }));
  assert.ok(pub.includes("list_services") && pub.includes("send_enquiry"));
  assert.ok(!pub.includes("list_leads") && !pub.includes("record_payment"));
  const own = names(await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, OWNER));
  assert.ok(own.includes("list_leads") && own.includes("update_lead"));
});

test("MCP: owner tools are locked without the token", async () => {
  const r = await call("list_leads", {});
  assert.equal(r.body.error.code, -32602);
  const bad = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, `Bearer ${"x".repeat(40)}`);
  assert.equal(bad.status, 401);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "Bearer short")).status, 401);
});

test("MCP: public tools return prices and quote split; invalid totals are errors", async () => {
  const s = await call("list_services", {});
  assert.match(s.body.result.content[0].text, /Website Development/);
  const q = await call("estimate_quote", { service: "website-development", total_inr: 20000 });
  assert.equal(JSON.parse(q.body.result.content[0].text).token, 1000);
  const low = await call("estimate_quote", { service: "website-development", total_inr: 10 });
  assert.equal(low.body.result.isError, true);
  assert.equal((await call("get_service", { service: "nope" })).body.result.isError, true);
});

test("MCP: enquiry creates a lead; owner can find, update and note it", async () => {
  const e = await call("send_enquiry", { service: "video-editing", name: "Test Client", whatsapp: "9876543211", message: "Need 5 reels" });
  const ref = JSON.parse(e.body.result.content[0].text).ref;
  assert.match(ref, /^NP-/);
  const found = JSON.parse((await call("list_leads", { search: "Test Client" }, OWNER)).body.result.content[0].text);
  assert.equal(found.total, 1);
  assert.equal(found.leads[0].source, "mcp");
  const up = await call("update_lead", { ref, status: "contacted", follow_up_date: "", add_note: "called" }, OWNER);
  assert.equal(JSON.parse(up.body.result.content[0].text).status, "contacted");
  const det = JSON.parse((await call("get_lead", { ref }, OWNER)).body.result.content[0].text);
  assert.match(det.notes, /called/);
  assert.equal((await call("update_lead", { ref, status: "bogus" }, OWNER)).body.result.isError, true);
  assert.equal((await call("record_payment", { ref, milestone: "advance", confirm: false }, OWNER)).body.result.isError, true);
});

test("MCP: summary works and a bad request is rejected", async () => {
  await startBooking({ store: getStore(), gateway: { createOrder: async ({ amountPaise }: any) => ({ id: "o_m", amount: amountPaise, currency: "INR" }), fetchPayment: async () => { throw new Error("x"); } } } as any, { service: "video-editing", name: "Priya S", phone: "9876543210", email: "p@x.com", description: "Edit my reels please", budget: 1500 });
  const sum = JSON.parse((await call("dashboard_summary", {}, OWNER)).body.result.content[0].text);
  assert.ok(sum.totalLeads >= 1);
  assert.equal((await mcp([])).status, 400);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "nope" })).body.error.code, -32601);
});

test("MCP: owner can add a lead by hand and get a WhatsApp link; bad input is rejected", async () => {
  const c = await call("create_lead", { name: "Manual Client", phone: "+91 98765 11111", service: "website-development", budget_inr: 20000, source: "Instagram DM", follow_up_date: "", note: "met at event" }, OWNER);
  const l = JSON.parse(c.body.result.content[0].text);
  assert.equal(l.source, "instagram-dm"); assert.equal(l.phone, "+919876511111"); assert.equal(l.budget, 20000);
  assert.equal((await call("create_lead", { name: "X", phone: "123", service: "website-development" }, OWNER)).body.result.isError, true);
  assert.equal((await call("create_lead", { name: "No Auth", phone: "9876511112", service: "video-editing" })).body.error.code, -32602); // public tier can't
  const w = JSON.parse((await call("whatsapp_link", { ref: l.ref, message: "Hi Manual, aapka website quote bhej raha hu.", log_note: true }, OWNER)).body.result.content[0].text);
  assert.match(w.link, /^https:\/\/wa\.me\/919876511111\?text=Hi%20Manual/);
  assert.match(JSON.parse((await call("get_lead", { ref: l.ref }, OWNER)).body.result.content[0].text).notes, /WhatsApp draft/);
});
