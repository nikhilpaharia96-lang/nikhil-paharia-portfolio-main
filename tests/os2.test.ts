import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const os = await import("../api/_lib/os.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { createManualLead, updateBooking, computeStats } = await import("../api/_lib/adminService.js");
const { bookingRef, istToday, isClosedStatus, BOOKING_STATUSES } = await import("../shared/booking.js");
const { projectProgress } = await import("../shared/os2.js");

const today = istToday();
const inDays = (n: number) => istToday(Date.now() + n * 86_400_000);
const refOf = (b: { id: string }) => bookingRef(b.id);
let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; query?: any } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `4.4.${++n}.1`, origin: "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}

test("Lost status: valid, closed, excluded from follow-ups and outstanding", async () => {
  setKv(new MemoryKv());
  assert.ok(BOOKING_STATUSES.includes("lost")); assert.ok(isClosedStatus("lost"));
  const b = await createManualLead(getStore(), { name: "Lost Lalit", phone: "9876500101", service: "website-development", budget: 20000, followUpAt: today });
  assert.equal(computeStats(await getStore().list(500)).followUpsDue, 1);
  await updateBooking(getStore(), b.id, { status: "lost" });
  assert.equal(computeStats(await getStore().list(500)).followUpsDue, 0);
  assert.equal((await os.businessOverview()).followUpsToday.length, 0);
});

test("contact history + client lifetime value (matched by phone)", async () => {
  setKv(new MemoryKv());
  const a = await createManualLead(getStore(), { name: "Repeat Rita", phone: "9876500202", service: "website-development", budget: 20000 });
  const b2 = await createManualLead(getStore(), { name: "Repeat Rita", phone: "+91 98765 00202", service: "video-editing", budget: 5000 });
  await updateBooking(getStore(), a.id, { status: "completed" });
  await assert.rejects(os.logContact({ leadRef: "NP-ZZZZZZZZ", summary: "hello there" }), /No lead/);
  await assert.rejects(os.logContact({ leadRef: refOf(a), summary: "x" }), /at least 2/);
  await assert.rejects(os.logContact({ leadRef: refOf(a), summary: "ok then", channel: "pigeon" }), /Channel/);
  await os.logContact({ leadRef: refOf(a), channel: "call", direction: "in", summary: "Asked for a quote" });
  await os.logContact({ leadRef: refOf(b2), channel: "whatsapp", summary: "Sent reel samples" });
  assert.equal((await os.listContacts(refOf(a))).length, 1);
  const v = await os.clientView(refOf(b2));
  assert.equal(v.bookings, 2); assert.equal(v.lifetimeValue, 0); // nothing received yet — never invented
  assert.equal(v.communications.length, 2); assert.equal(v.status, "past client");
});

test("projects: milestones drive progress; leadRef fills client + budget; calendar merges every dated item", async () => {
  setKv(new MemoryKv());
  const lead = await createManualLead(getStore(), { name: "Project Priya", phone: "9876500303", service: "website-development", budget: 30000, followUpAt: inDays(2) });
  await assert.rejects(os.createProject({ title: "x" }), /title/);
  await assert.rejects(os.createProject({ title: "Site", deadline: "soon" }), /YYYY-MM-DD/);
  await assert.rejects(os.createProject({ title: "Site", leadRef: "NP-ZZZZZZZZ" }), /No lead/);
  let p = await os.createProject({ title: "Priya website", leadRef: refOf(lead), deadline: inDays(5), status: "in_progress" });
  assert.equal(p.clientName, "Project Priya"); assert.equal(p.budget, lead.quote.total);
  p = await os.updateProject(p.id, { addMilestone: { title: "Design approved", due: inDays(3), amount: 10000 } });
  p = await os.updateProject(p.id, { addMilestone: { title: "Launch", due: inDays(5) } });
  assert.equal(projectProgress(p), 0);
  p = await os.updateProject(p.id, { toggleMilestone: p.milestones[0].id });
  assert.equal(projectProgress(p), 50);
  await assert.rejects(os.updateProject(p.id, { toggleMilestone: "nope" }), /not found/i);
  await os.createEvent({ title: "Kickoff call", date: inDays(1), time: "11:30", type: "meeting", leadRef: refOf(lead) });
  await assert.rejects(os.createEvent({ title: "Bad", date: inDays(1), time: "25:99" }), /HH:MM/);
  await os.createTask({ title: "Prepare mockups", due: inDays(2) });
  const items = await os.calendarItems(today, inDays(7));
  const kinds = items.map((i) => i.kind);
  for (const k of ["event", "deadline", "milestone", "task", "followup"]) assert.ok(kinds.includes(k as any), `calendar has ${k}`);
  assert.equal(items.filter((i) => i.kind === "milestone").length, 1); // the done milestone is not listed
  assert.deepEqual(items.map((i) => i.date), [...items.map((i) => i.date)].sort());
  await assert.rejects(os.calendarItems(today, inDays(400)), /too long/);
  const o = await os.businessOverview();
  assert.equal(o.totals.ongoingProjects, 1); assert.equal(o.deadlines[0].title, "Priya website");
  await os.updateProject(p.id, { status: "delivered" });
  assert.equal(projectProgress(await os.getProject(p.id)), 100);
  assert.equal((await os.businessOverview()).totals.ongoingProjects, 0);
});

test("admin HTTP + MCP expose phase-2 data with auth", async () => {
  setKv(new MemoryKv());
  assert.equal((await call("os-projects", "GET")).status, 401);
  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
  const lead = await createManualLead(getStore(), { name: "HTTP Hari", phone: "9876500404", service: "video-editing", budget: 6000 });
  assert.equal((await call("os-project", "POST", { cookie, body: { op: "create", title: "Reels pack", leadRef: refOf(lead) } })).status, 200);
  assert.equal((await call("os-projects", "GET", { cookie })).body.projects.length, 1);
  assert.equal((await call("os-event", "POST", { cookie, body: { op: "create", title: "Call Hari", date: today } })).status, 200);
  assert.equal((await call("os-event", "POST", { cookie, body: { op: "create", title: "", date: today } })).status, 400);
  assert.equal((await call("os-contact", "POST", { cookie, body: { leadRef: refOf(lead), channel: "whatsapp", summary: "Shared price list" } })).status, 200);
  assert.equal((await call("os-client", "GET", { cookie, query: { ref: refOf(lead) } })).body.communications.length, 1);
  assert.ok((await call("os-calendar", "GET", { cookie, query: { from: today, to: today } })).body.items.length >= 1);
  assert.equal((await call("os-calendar", "GET", { cookie, query: { from: "bad", to: today } })).status, 400);

  const rpc = (name: string, args: unknown = {}) => {
    const out: any = {}; const res: any = { setHeader() {}, status(c: number) { out.s = c; return this; }, json(b: unknown) { out.b = b; return this; }, end() { return this; } };
    return handler({ method: "POST", query: { action: "mcp" }, headers: { host: "site.test", "x-forwarded-for": `3.3.${++n}.1`, authorization: `Bearer ${"t".repeat(40)}` }, body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } } } as any, res).then(() => JSON.parse(out.b.result.content[0].text));
  };
  const proj = (await rpc("list_client_projects")).projects[0];
  const upd = await rpc("update_project", { id: proj.id, add_milestone: { title: "Delivery", due: today, amount: 3000 } });
  assert.equal(upd.milestones.length, 1);
  assert.equal((await rpc("get_project_details", { id: proj.id })).progress, 0);
  await rpc("log_contact", { ref: refOf(lead), summary: "Booked call", channel: "call" });
  assert.equal((await rpc("list_client_communications", { ref: refOf(lead) })).contacts.length, 2);
  assert.equal((await rpc("get_client_details", { ref: refOf(lead) })).bookings, 1);
  await rpc("create_event", { title: "Review", date: today, time: "10:00" });
  assert.ok((await rpc("list_events", { from: today, to: today })).items.length >= 3);
});
