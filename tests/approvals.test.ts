import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const ap = await import("../api/_lib/osApprovals.js");
const os = await import("../api/_lib/os.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { createManualLead } = await import("../api/_lib/adminService.js");
const { bookingRef } = await import("../shared/booking.js");

let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; bearer?: boolean } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `9.9.${++n}.1`, origin: "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  if (o.bearer) headers.authorization = `Bearer ${"t".repeat(40)}`;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action }, headers, body: o.body } as any, res).then(() => out);
}
const rpc = (name: string, args: unknown = {}) => call("mcp", "POST", { bearer: true, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } }).then((o) => {
  const r = o.body?.result; if (r?.isError) return { error: r.content[0].text }; return JSON.parse(r.content[0].text);
});

async function paidLead(phone: string) {
  const b = await createManualLead(getStore(), { name: "Appr Ove", phone, service: "website-development", budget: 20000 });
  const full = (await getStore().get(b.id))!; full.paymentStatus = "paid"; await getStore().save(full);
  return bookingRef(b.id);
}

test("record_payment only queues a request; owner approval records it exactly once", async () => {
  setKv(new MemoryKv());
  const ref = await paidLead("9876500901");
  assert.equal((await rpc("record_payment", { ref, milestone: "advance", confirm: false })).error !== undefined, true);
  const r = await rpc("record_payment", { ref, milestone: "advance", amount_inr: 5000, confirm: true });
  assert.equal(r.status, "pending_approval");
  assert.equal((await getStore().get((await getStore().list(500)).find((b) => bookingRef(b.id) === ref)!.id))!.payments.length, 0); // nothing recorded
  assert.equal((await rpc("record_payment", { ref, milestone: "advance", amount_inr: 5000, confirm: true })).approval_id, r.approval_id); // no duplicate
  assert.equal((await rpc("list_pending_approvals")).pending.length, 1);
  assert.equal((await os.businessOverview()).pendingApprovals, 1);

  // the MCP token can NOT approve: the admin endpoint needs the password session
  assert.equal((await call("os-approval", "POST", { bearer: true, body: { op: "approve", id: r.approval_id } })).status, 401);

  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
  assert.equal((await call("os-approvals", "GET", { cookie })).body.approvals.length, 1);
  const done = (await call("os-approval", "POST", { cookie, body: { op: "approve", id: r.approval_id } })).body.approval;
  assert.equal(done.status, "approved");
  const b = (await getStore().list(500)).find((x) => bookingRef(x.id) === ref)!;
  assert.equal(b.payments.length, 1); assert.equal(b.payments[0].amount, 5000);
  assert.equal((await call("os-approval", "POST", { cookie, body: { op: "approve", id: r.approval_id } })).status, 409); // never twice
  assert.equal((await getStore().list(500)).find((x) => bookingRef(x.id) === ref)!.payments.length, 1);
  assert.ok((await os.listActivity(20)).some((a) => a.action === "approval.approve"));
});

test("reject records nothing; failures are surfaced, not hidden", async () => {
  setKv(new MemoryKv());
  const ref = await paidLead("9876500902");
  const a = await ap.requestPayment("mcp", { ref, milestone: "final" });
  assert.equal((await ap.decide(a.id, false)).status, "rejected");
  assert.equal((await getStore().list(500)).find((x) => bookingRef(x.id) === ref)!.payments.length, 0);
  await assert.rejects(() => ap.requestPayment("mcp", { ref: "NP-NOPE0000", milestone: "final" }));
  await assert.rejects(() => ap.requestPayment("mcp", { ref, milestone: "bonus" }));
  // payment recorded by other means before approval → approval fails cleanly
  const a2 = await ap.requestPayment("mcp", { ref, milestone: "final" });
  const t = (await getStore().list(500)).find((x) => bookingRef(x.id) === ref)!;
  t.payments.push({ id: "z", milestone: "final", amount: 1, method: "manual", at: new Date().toISOString() } as any); await getStore().save(t);
  const f = await ap.decide(a2.id, true);
  assert.equal(f.status, "failed"); assert.match(f.result!, /already recorded/);
});
