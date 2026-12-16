import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const os = await import("../api/_lib/os.js");
const { runCommand } = await import("../api/_lib/osCommand.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { createManualLead } = await import("../api/_lib/adminService.js");
const { istToday } = await import("../shared/booking.js");

let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; origin?: string; query?: any } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `5.5.${++n}.1`, origin: o.origin ?? "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}
const login = async () => (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
const today = istToday();
const tomorrow = istToday(Date.now() + 86_400_000);
const yesterday = istToday(Date.now() - 86_400_000);

test("tasks: validation, create/update/complete/delete and ordering", async () => {
  setKv(new MemoryKv());
  await assert.rejects(os.createTask({ title: "x" }), /title/);
  await assert.rejects(os.createTask({ title: "Call Rahul", due: "tomorrow" }), /YYYY-MM-DD/);
  await assert.rejects(os.createTask({ title: "Call Rahul", priority: "asap" }), /Priority/);
  const a = await os.createTask({ title: "Send quote", due: tomorrow, priority: "high", category: "client" });
  const b = await os.createTask({ title: "Pay hosting", due: yesterday, priority: "low", category: "finance" });
  const c = await os.createTask({ title: "No date" });
  assert.deepEqual((await os.listTasks()).map((t) => t.title), ["Pay hosting", "Send quote", "No date"]); // overdue first
  const done = await os.completeTask(b.id);
  assert.equal(done.done, true); assert.ok(done.doneAt);
  assert.equal((await os.listTasks()).at(-1)?.title, "Pay hosting"); // done sinks
  assert.equal((await os.updateTask(a.id, { priority: "urgent" })).priority, "urgent");
  await os.deleteTask(c.id);
  await assert.rejects(os.updateTask("nope", { title: "zz" }), /not found/i);
});

test("overview + search + commands use real data and never invent profit", async () => {
  setKv(new MemoryKv());
  const lead = await createManualLead(getStore(), { name: "Overview Rahul", phone: "9876500001", service: "website-development", budget: 20000, followUpAt: today });
  await os.createTask({ title: "Prepare Rahul quote", due: today, leadRef: `NP-${lead.id.slice(0, 8).toUpperCase()}` });
  await os.createTask({ title: "Old thing", due: yesterday });
  const o = await os.businessOverview();
  assert.ok(o.followUpsToday.some((l) => l.name === "Overview Rahul"));
  assert.equal(o.tasks.dueToday.length, 1); assert.equal(o.tasks.overdue, 1);
  assert.equal(o.expenses, 0); assert.equal(o.netProfit, o.totals.revenue === 0 ? 0 : o.netProfit); // real numbers: nothing recorded → zero, never invented
  const s = await os.globalSearch("rahul");
  assert.ok(s.leads.length >= 1 && s.tasks.length === 1);
  await assert.rejects(os.globalSearch("a"), /2 characters/);

  const f = await runCommand("Show today's pending follow-ups");
  assert.equal(f.intent, "followups");
  assert.match(JSON.stringify(f.blocks), /Overview Rahul/);
  assert.equal((await runCommand("show pending payments")).intent, "payments");
  assert.equal((await runCommand("What should I focus on today?")).intent, "focus");
  const rep = await runCommand("Generate my weekly business report");
  assert.equal(rep.intent, "report"); assert.match(JSON.stringify(rep.blocks), /not tracked yet/);
  const q = await runCommand("Create a quotation for ₹15,000");
  assert.equal(q.intent, "quote"); assert.match(JSON.stringify(q.blocks), /15,000/);
  assert.equal((await runCommand("Find Overview")).intent, "search");
  assert.equal((await runCommand("tell me a joke")).intent, "help");
});

test("admin HTTP: os-* actions need a session and a same-origin POST; writes are logged", async () => {
  setKv(new MemoryKv());
  assert.equal((await call("os-overview", "GET")).status, 401);
  assert.equal((await call("os-task", "POST", { body: { op: "create", title: "x" } })).status, 401);
  const cookie = await login();
  assert.equal((await call("os-task", "POST", { cookie, origin: "https://evil.com", body: { op: "create", title: "Nope" } })).status, 403);
  const c = await call("os-task", "POST", { cookie, body: { op: "create", title: "Follow up Priya", due: today, priority: "high" } });
  assert.equal(c.status, 200);
  assert.equal((await call("os-task", "POST", { cookie, body: { op: "create", title: "" } })).status, 400);
  assert.equal((await call("os-task", "POST", { cookie, body: { op: "complete", id: c.body.task.id } })).body.task.done, true);
  assert.equal((await call("os-tasks", "GET", { cookie })).body.tasks.length, 1);
  const cmd = await call("os-command", "POST", { cookie, body: { text: "show pending payments" } });
  assert.equal(cmd.body.intent, "payments");
  assert.equal((await call("os-command", "POST", { cookie, body: { text: " " } })).status, 400);
  const log = (await call("os-activity", "GET", { cookie })).body.activity;
  assert.ok(log.some((a: any) => a.action === "task.create") && log.some((a: any) => a.action === "payments"));
  assert.equal((await call("os-overview", "GET", { cookie })).body.today, today);
});

test("MCP: task tools, overview, search and activity log; permissions in tools/list", async () => {
  setKv(new MemoryKv());
  const rpc = (name: string, args: unknown = {}, auth = `Bearer ${"t".repeat(40)}`) => {
    const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `6.6.${++n}.1`, authorization: auth };
    const out: any = { status: 0, body: null };
    const res: any = { setHeader() {}, status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
    return handler({ method: "POST", query: { action: "mcp" }, headers, body: { jsonrpc: "2.0", id: 1, method: name === "tools/list" ? "tools/list" : "tools/call", params: name === "tools/list" ? {} : { name, arguments: args } } } as any, res).then(() => out.body);
  };
  const list = await rpc("tools/list");
  const perm = Object.fromEntries(list.result.tools.map((t: any) => [t.name, t._meta.permission]));
  assert.equal(perm.list_tasks, "read"); assert.equal(perm.create_task, "write"); assert.equal(perm.record_payment, "approval");
  const made = JSON.parse((await rpc("create_task", { title: "Ring Amit", due: today, priority: "urgent" })).result.content[0].text);
  assert.equal(made.priority, "urgent");
  assert.equal((await rpc("create_task", { title: "", due: "x" })).result.isError, true);
  assert.equal(JSON.parse((await rpc("list_tasks", {})).result.content[0].text).total, 1);
  assert.equal(JSON.parse((await rpc("complete_task", { id: made.id })).result.content[0].text).done, true);
  assert.equal(JSON.parse((await rpc("list_tasks", {})).result.content[0].text).total, 0);
  assert.ok(JSON.parse((await rpc("get_business_overview")).result.content[0].text).today);
  const logs = JSON.parse((await rpc("get_ai_activity_logs", {})).result.content[0].text).activity;
  assert.ok(logs.some((a: any) => a.action === "create_task" && a.ok) && logs.some((a: any) => a.action === "create_task" && !a.ok));
  
});
