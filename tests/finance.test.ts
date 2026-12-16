import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const os = await import("../api/_lib/os.js");
const fin = await import("../api/_lib/osFinance.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { createManualLead } = await import("../api/_lib/adminService.js");
const { istToday } = await import("../shared/booking.js");
const { financeReport, validateExpense, quoteState } = await import("../shared/finance.js");
const { bookStorePreset } = await import("../shared/quotation.js");
const { newDoc } = await import("../shared/documents.js");

const today = istToday();
let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; query?: any } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `5.5.${++n}.1`, origin: "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}
const rpc = (name: string, args: unknown = {}) => {
  const out: any = {}; const res: any = { setHeader() {}, status(c: number) { out.s = c; return this; }, json(b: unknown) { out.b = b; return this; }, end() { return this; } };
  return handler({ method: "POST", query: { action: "mcp" }, headers: { host: "site.test", "x-forwarded-for": `6.6.${++n}.1`, authorization: `Bearer ${"t".repeat(40)}` }, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } } as any, res).then(() => {
    const r = out.b?.result; if (!r) return out.b; if (r.isError) return { error: r.content[0].text }; return JSON.parse(r.content[0].text);
  });
};

test("pure: expense validation, quote expiry and report maths", () => {
  assert.equal(validateExpense({ amount: 0, date: today }, true).ok, false);
  assert.equal(validateExpense({ amount: 500, date: "nope" }, true).ok, false);
  assert.equal(validateExpense({ amount: 500, date: today, category: "yacht" }, true).ok, false);
  assert.equal(validateExpense({ amount: 500.4, date: today, category: "ads" }, true).ok, true);
  assert.equal(quoteState({ status: "sent", date: "2026-01-01", validDays: 15 }, "2026-02-01"), "expired");
  assert.equal(quoteState({ status: "accepted", date: "2026-01-01", validDays: 15 }, "2026-02-01"), "accepted");
  assert.equal(quoteState({ status: "draft", date: "2026-01-01", validDays: 15 }, "2026-02-01"), "draft");
  const r = financeReport({ payments: [{ date: "2026-03-05", amount: 10000 }, { date: "2026-04-02", amount: 5000 }], expenses: [{ date: "2026-03-10", amount: 2000, category: "ads" }, { date: "2026-05-01", amount: 900, category: "tools" }], invoices: [], quotes: [], outstandingFromLeads: 7000, today: "2026-06-01" }, "2026-03-01", "2026-04-30");
  assert.equal(r.revenue, 15000); assert.equal(r.expenses, 2000); assert.equal(r.profit, 13000); assert.equal(r.margin, 87);
  assert.deepEqual(r.byMonth.map((m) => [m.month, m.profit]), [["2026-03", 8000], ["2026-04", 5000]]);
  assert.equal(financeReport({ payments: [], expenses: [], invoices: [], quotes: [], outstandingFromLeads: 0, today }, "2026-01-01", "2026-12-31").margin, null);
});

test("expenses, server quotations/documents, import and the finance report over HTTP", async () => {
  setKv(new MemoryKv());
  assert.equal((await call("os-finance", "GET")).status, 401);
  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];

  assert.equal((await call("os-expense", "POST", { cookie, body: { op: "create", amount: -5, date: today } })).status, 400);
  const e = (await call("os-expense", "POST", { cookie, body: { op: "create", amount: 1200, date: today, category: "hosting", vendor: "Vercel" } })).body.expense;
  assert.equal((await call("os-expense", "POST", { cookie, body: { op: "update", id: e.id, amount: 1500 } })).body.expense.amount, 1500);

  // overview now has real numbers
  const ov = await os.businessOverview();
  assert.equal(ov.expenses, 1500); assert.equal(ov.netProfit, -1500);

  // quotation save / list / state / delete
  const q = bookStorePreset(today, await fin.nextQuoteNumber(today)); q.clientName = "Asha"; q.status = "sent"; q.date = "2020-01-01";
  assert.equal((await call("os-quote", "POST", { cookie, body: { op: "save", quotation: { ...q, items: [] } } })).status, 400);
  assert.equal((await call("os-quote", "POST", { cookie, body: { op: "save", quotation: q } })).status, 200);
  const list = (await call("os-quotes", "GET", { cookie })).body;
  assert.equal(list.quotes[0].state, "expired"); assert.ok(list.next.startsWith("QTN-"));

  // documents
  const inv = newDoc("invoice", today, []); inv.clientName = "Asha"; inv.items = [{ item: "Site", amount: 10000 }]; inv.paid = 4000;
  assert.equal((await call("os-doc", "POST", { cookie, body: { op: "save", doc: inv } })).status, 200);
  assert.equal((await call("os-doc", "POST", { cookie, body: { op: "save", doc: { ...inv, clientName: "", clientCompany: "" } } })).status, 400);

  // import from the browser: valid rows copied, existing + invalid skipped
  const q2 = bookStorePreset(today, "QTN-2026-777");
  const imp = (await call("os-import", "POST", { cookie, body: { quotes: [q2, q, { junk: 1 }], docs: [inv] } })).body;
  assert.deepEqual(imp, { quotes: 1, docs: 0, skipped: 3 });

  const rep = (await call("os-finance", "GET", { cookie })).body.report;
  assert.equal(rep.expenses, 1500); assert.equal(rep.revenue, 0); assert.equal(rep.invoices.balance, 6000); assert.equal(rep.quotations.expired, 1);
  assert.equal((await call("os-quote", "POST", { cookie, body: { op: "delete", number: "QTN-NOPE" } })).status, 404);
  assert.equal((await call("os-expense", "POST", { cookie, body: { op: "delete", id: e.id } })).status, 200);
});

test("revenue/payments come only from really recorded payments", async () => {
  setKv(new MemoryKv());
  const b = await createManualLead(getStore(), { name: "Pay Pal", phone: "9876500777", service: "website-development", budget: 20000 });
  assert.equal((await fin.listPayments()).length, 0);
  assert.equal((await fin.financeSummary(today.slice(0, 4) + "-01-01", today)).revenue, 0);
  const full = (await getStore().get(b.id))!;
  full.payments.push({ id: "p1", milestone: "advance", amount: 6000, method: "manual", at: new Date().toISOString() });
  await getStore().save(full);
  const pays = await fin.listPayments();
  assert.equal(pays.length, 1); assert.equal(pays[0].amount, 6000);
  assert.equal((await fin.financeSummary(today.slice(0, 4) + "-01-01", today)).revenue, 6000);
});

test("MCP finance tools: draft quotation, update, report, expense, payments", async () => {
  setKv(new MemoryKv());
  const base = (await rpc("get_profit_loss")).revenue; // the in-memory booking store is shared across tests
  const c = await rpc("create_quotation", { client_name: "Ravi", service: "website-development", client_phone: "9876543210" });
  assert.ok(c.number.startsWith("QTN-")); assert.equal(c.status, "draft"); assert.equal(c.total_inr, 4999); // real starting price
  assert.equal((await rpc("create_quotation", { client_name: "X", service: "nonsense" })).error !== undefined, true);
  const c2 = await rpc("create_quotation", { client_name: "Meera", service: "video-editing", items: [{ item: "Reels x10", amount_inr: 3000 }] });
  assert.equal(c2.total_inr, 3000); assert.notEqual(c2.number, c.number);
  const up = await rpc("update_quotation", { number: c.number, status: "sent" });
  assert.equal(up.status, "sent");
  assert.equal((await rpc("list_quotations", { status: "sent" })).quotations.length, 1);
  assert.equal((await rpc("get_quotation", { number: c.number })).clientName, "Ravi");
  const pdf = await rpc("generate_quotation_pdf", { number: c.number });
  assert.ok(String(pdf.share_link).includes("/q#") && pdf.pdf);
  const ex = await rpc("record_expense", { amount_inr: 799, category: "tools", note: "Canva" });
  assert.equal(ex.amount_inr, 799);
  assert.equal((await rpc("record_expense", { amount_inr: 5, category: "boat" })).error !== undefined, true);
  const pl = await rpc("get_profit_loss");
  assert.equal(pl.expenses, 799); assert.equal(pl.revenue, base); assert.equal(pl.net_profit, base - 799);
  assert.equal((await rpc("get_financial_report")).quotations.sent, 1);
  assert.equal((await rpc("list_payments")).total_inr, base);
  const log = await os.listActivity(20);
  assert.ok(log.some((a) => a.action === "quotation.create" && a.actor === "mcp") && log.some((a) => a.action === "expense.create"));
});
