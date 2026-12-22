import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
setKv(new MemoryKv());
const { default: handler } = await import("../api/admin/[action].js");
const { decodeDoc } = await import("../shared/docLink.js");
const { applyDocFields, DocFieldError } = await import("../shared/documentFields.js");
const { newDoc } = await import("../shared/documents.js");

let n = 0;
function mcp(body: unknown, auth?: string) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `8.8.${++n}.1` };
  if (auth) headers.authorization = auth;
  const out: { status: number; body: any } = { status: 0, body: null };
  const res: any = { setHeader() {}, status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method: "POST", query: { action: "mcp" }, headers, body } as any, res).then(() => out);
}
const OWNER = `Bearer ${"t".repeat(40)}`;
const call = (name: string, args: unknown, auth: string | undefined = OWNER) => mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, auth);
const data = (r: any) => JSON.parse(r.body.result.content[0].text);
const isErr = (r: any) => r.body.result?.isError === true;

test("MCP documents: every document tool is owner-only, and there is no delete tool", async () => {
  const pub = (await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result.tools.map((t: any) => t.name);
  const own = (await mcp({ jsonrpc: "2.0", id: 1, method: "tools/list" }, OWNER)).body.result.tools;
  const names = own.map((t: any) => t.name);
  for (const t of ["list_documents", "get_document", "create_document", "update_document", "document_client_link", "invoice_reminder", "update_expense"]) {
    assert.ok(names.includes(t), t); assert.ok(!pub.includes(t), `${t} must not be public`);
  }
  assert.ok(!names.some((x: string) => /delete|remove|approve/.test(x)), "no delete/approve tools");
  const perm = (x: string) => own.find((t: any) => t.name === x)._meta.permission;
  assert.equal(perm("list_documents"), "read"); assert.equal(perm("create_document"), "write"); assert.equal(perm("update_document"), "write");
  const anon = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_document", arguments: { type: "invoice" } } }); // no auth header
  assert.equal(anon.body.error.code, -32602);
});

test("MCP documents: create an invoice, read it back, update it, get its online link and a reminder", async () => {
  const c = data(await call("create_document", { type: "invoice", client_name: "Rahul Sharma", client_company: "Sharma Books", client_phone: "+91 98765 43210", items: [{ item: "Advance 30%", amount_inr: 1800 }] }));
  assert.match(c.number, /^INV-\d{4}-001$/);
  const second = data(await call("create_document", { type: "invoice", client_name: "Other", items: [{ item: "x", amount_inr: 100 }] }));
  assert.match(second.number, /-002$/);
  const got = data(await call("get_document", { id: c.id }));
  assert.equal(got.clientPhone, "9876543210"); assert.equal(got.upi, "9395722454@nyes"); assert.equal(got.items[0].amount, 1800);
  assert.equal(data(await call("list_documents", { type: "invoice", search: "sharma" })).total, 1);
  const up = data(await call("update_document", { id: c.id, paid_inr: 300, notes: "Paid partly" }));
  assert.equal(up.updated, true);
  assert.equal(data(await call("get_document", { id: c.id })).paid, 300);
  const link = data(await call("document_client_link", { id: c.id }));
  assert.match(link.share_link, /^https:\/\/www\.nikhilpaharia\.online\/d#/);
  assert.equal(link.qr_ready, true);
  const back = await decodeDoc(link.share_link.split("#")[1]);
  assert.equal(back?.clientName, "Rahul Sharma"); assert.equal(back?.paid, 300);
  const rem = data(await call("invoice_reminder", { id: c.id }));
  assert.equal(rem.balance_inr, 1500); assert.match(rem.whatsapp_link, /^https:\/\/wa\.me\/919876543210\?text=/);
});

test("MCP documents: policies, receipts and bad input", async () => {
  const p = data(await call("create_document", { type: "privacy", business: "Sharma Books", email: "hello@sharmabooks.in" }));
  assert.equal(p.id, "privacy:Sharma Books");
  assert.ok(isErr(await call("create_document", { type: "privacy", business: "Sharma Books" }))); // duplicate id
  assert.ok(isErr(await call("update_document", { id: p.id, business: "Renamed" }))); // cannot rename
  assert.ok(isErr(await call("create_document", { type: "terms" }))); // business name required
  assert.ok(isErr(await call("create_document", { type: "nope" })));
  assert.ok(isErr(await call("create_document", { type: "receipt", client_name: "X", amount_inr: -5 })));
  assert.ok(isErr(await call("create_document", { type: "receipt", client_name: "X", amount_inr: "100" }))); // must be a number
  assert.ok(isErr(await call("create_document", { type: "invoice", client_name: "X", evil: "<script>" }))); // unknown key
  assert.ok(isErr(await call("get_document", { id: "INV-9999-001" })));
  assert.ok(isErr(await call("invoice_reminder", { id: p.id }))); // not an invoice
  const r = data(await call("create_document", { type: "receipt", client_name: "Rahul", amount_inr: 1800, total_project_inr: 6000, mode: "UPI", reference: "UTR123" }));
  assert.match(r.number, /^RCT-/);
  const agr = data(await call("create_document", { type: "agreement", client_name: "Rahul", fee_inr: 6000, milestones: [{ label: "a", percent: 60 }, { label: "b", percent: 40 }] }));
  assert.match(agr.number, /^AGR-/);
  assert.ok(isErr(await call("create_document", { type: "agreement", client_name: "R", fee_inr: 6000, milestones: [{ label: "a", percent: 10 }] }))); // must total 100
});

test("MCP documents: field mapper is strict about types and sizes", () => {
  const d = newDoc("invoice", "2026-12-14");
  assert.throws(() => applyDocFields(d, { items: "nope" }), DocFieldError);
  assert.throws(() => applyDocFields(d, { items: [{ item: 5, amount_inr: 1 }] }), DocFieldError);
  assert.throws(() => applyDocFields(d, { due_days: 1.5 }), DocFieldError);
  assert.throws(() => applyDocFields(d, { signed: "yes" }), DocFieldError);
  assert.throws(() => applyDocFields(d, { start_date: "tomorrow" }), DocFieldError);
  assert.throws(() => applyDocFields(d, { groups: Array.from({ length: 21 }, () => ({ heading: "h", points: ["p"] })) }), DocFieldError);
  const ok = applyDocFields(d, { client_name: "  Anita  ", tax_percent: 18, client_phone: "+919876543210" });
  assert.equal(ok.clientName, "Anita"); assert.equal(ok.taxPercent, 18); assert.equal(ok.clientPhone, "9876543210");
  assert.equal(applyDocFields(d, { client_name: "x".repeat(500) }).clientName.length, 80);
});

test("MCP: update_expense corrects an expense; update_quotation can replace pricing rows", async () => {
  const e = data(await call("record_expense", { amount_inr: 500, category: "tools", vendor: "Canva" }));
  const u = data(await call("update_expense", { id: e.id, amount_inr: 650, note: "annual" }));
  assert.equal(u.amount_inr, 650);
  assert.ok(isErr(await call("update_expense", { id: e.id, amount_inr: -1 })));
  assert.ok(isErr(await call("update_expense", { id: "missing", amount_inr: 5 })));
  const q = data(await call("create_quotation", { client_name: "Q Client", service: "website-development" }));
  await call("update_quotation", { number: q.number, items: [{ item: "Design", amount_inr: 2000 }, { item: "Build", amount_inr: 3000 }] });
  assert.equal(data(await call("get_quotation", { number: q.number })).total_inr ?? data(await call("get_quotation", { number: q.number })).total, 5000);
});

test("MCP: an AI can save a quotation with a custom 30/70 payment split (the Nomita example)", async () => {
  const q = data(await call("create_quotation", { client_name: "Nomita Paharia", service: "website-development", title: "Website Development", items: [{ item: "Website Development", amount_inr: 15000 }], milestones: [{ label: "Advance", percent: 30 }, { label: "On completion", percent: 70 }] }));
  assert.equal(q.status, "draft"); assert.equal(q.total_inr, 15000);
  const got = data(await call("get_quotation", { number: q.number }));
  assert.deepEqual(got.milestones, [{ label: "Advance", percent: 30 }, { label: "On completion", percent: 70 }]);
  assert.equal(got.clientName, "Nomita Paharia");
  assert.equal(data(await call("list_quotations", {})).quotations.some((x: any) => x.number === q.number), true);
  // percents must add up to 100, on create and on update
  assert.ok(isErr(await call("create_quotation", { client_name: "X", service: "website-development", milestones: [{ label: "a", percent: 30 }] })));
  assert.ok(isErr(await call("update_quotation", { number: q.number, milestones: [{ label: "a", percent: 99 }] })));
  await call("update_quotation", { number: q.number, milestones: [{ label: "Advance", percent: 50 }, { label: "On completion", percent: 50 }] });
  assert.deepEqual(data(await call("get_quotation", { number: q.number })).milestones.map((m: any) => m.percent), [50, 50]);
});
