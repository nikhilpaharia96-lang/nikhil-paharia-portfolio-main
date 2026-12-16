import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const { addProspect, actOnProspect, deleteProspect, listProspects } = await import("../api/_lib/prospects.js");
const { getStore } = await import("../api/_lib/bookingStore.js");
const { draftMessage, isProspectDue } = await import("../shared/prospects.js");

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-15T05:00:00Z");
const base = { name: "Glow Salon", service: "website-development", observation: "Instagram bio mein booking link nahi hai.", phone: "+91 98765 43210", instagram: "https://instagram.com/glow.salon/", area: "Ganeshguri" };

test("prospects: validation, cleanup and duplicates", async () => {
  setKv(new MemoryKv());
  await assert.rejects(addProspect({ ...base, observation: "" }), /one true thing/);
  await assert.rejects(addProspect({ ...base, phone: "123" }), /mobile/);
  const p = await addProspect(base);
  assert.equal(p.phone, "9876543210");
  assert.equal(p.instagram, "glow.salon");
  await assert.rejects(addProspect({ ...base, name: "Other" }), /already in the list/);
});

test("prospects: day 0 / 3 / 7 cadence, then stop", async () => {
  setKv(new MemoryKv());
  let p = await addProspect(base);
  assert.ok(isProspectDue(p, "2026-12-15"));
  assert.match(draftMessage(p), /booking link nahi hai\. Iske/);
  assert.doesNotMatch(draftMessage(p), /₹/);
  p = await actOnProspect(null, p.id, "sent", T0);
  assert.equal(p.nextAt, "2026-12-18");
  assert.ok(!isProspectDue(p, "2026-12-17") && isProspectDue(p, "2026-12-18"));
  await assert.rejects(actOnProspect(null, p.id, "sent", T0), /today/);
  p = await actOnProspect(null, p.id, "sent", T0 + 3 * DAY);
  assert.equal(p.nextAt, "2026-12-22");
  p = await actOnProspect(null, p.id, "sent", T0 + 7 * DAY);
  assert.equal(p.nextAt, "");
  await assert.rejects(actOnProspect(null, p.id, "sent", T0 + 9 * DAY), /Three messages/);
});

test("prospects: a reply becomes one lead; 'stop' is permanent", async () => {
  setKv(new MemoryKv());
  const p = await addProspect({ ...base, phone: "9812345678" });
  const before = (await getStore().list(500)).length;
  const q = await actOnProspect(getStore(), p.id, "to_lead", T0);
  assert.equal(q.status, "replied");
  assert.equal((await getStore().list(500)).length, before + 1);
  await assert.rejects(actOnProspect(getStore(), p.id, "to_lead", T0), /Already added/);
  await actOnProspect(null, p.id, "stop", T0);
  await assert.rejects(actOnProspect(null, p.id, "sent", T0 + DAY), /not to be messaged/);
  await assert.rejects(deleteProspect(p.id), /on purpose/);
  assert.equal((await listProspects()).length, 1);
});

test("prospects: admin API needs a session", async () => {
  for (const [action, method] of [["clients", "GET"], ["client-add", "POST"]]) {
    let status = 0;
    const res: any = { setHeader() {}, status(c: number) { status = c; return this; }, json() { return this; }, end() { return this; } };
    await handler({ method, query: { action }, headers: { host: "site.test" }, body: base } as any, res);
    assert.equal(status, 401);
  }
});

test("prospects: ready replies use only the listed starting price and no promises", async () => {
  const { replyOptions } = await import("../shared/prospects.js");
  for (const lang of ["hinglish", "hindi", "english"] as const) {
    const texts = replyOptions({ service: "video-editing", lang }).map((r) => r.text);
    assert.match(texts[0], /₹499/);
    assert.equal(texts.filter((t) => t.includes("₹")).length, 1);
    assert.ok(texts.some((t) => t.includes("https://www.nikhilpaharia.online/services/video-editing")));
  }
});

test("prospects: a pasted client message picks the right reply", async () => {
  const { suggestReply } = await import("../shared/prospects.js");
  const p = { service: "website-development", lang: "hinglish" } as const;
  const label = (m: string) => { const r = suggestReply(m, p); return r.stop ? "STOP" : r.label; };
  const cases: [string, string][] = [
    ["Website ka price kya hai?", "Price kitna?"], ["kitne ka banega", "Price kitna?"], ["Bahut mehenga hai", "Mehenga hai"],
    ["advance kyun dena hai", "Advance kyun?"], ["kitne din lagenge", "Kitne din?"], ["koi sample hai?", "Kaam dikhao"],
    ["sochke batata hu", "Baad mein"], ["hamare paas pehle se developer hai", "Pehle se hai"], ["aap par bharosa kaise kare", "Bharosa kaise?"],
    ["haan bhej do", "Haan, batao"], ["GST bill milega?", "Pata nahi / kuch aur"],
    ["not interested", "STOP"], ["mujhe nahi chahiye", "STOP"], ["message mat bhejo", "STOP"],
  ];
  for (const [msg, want] of cases) assert.equal(label(msg), want, msg);
});

test("prospects: edit, placeholder block, bulk import, funnel", async () => {
  setKv(new MemoryKv());
  const { editProspect, importProspects } = await import("../api/_lib/prospects.js");
  const { funnel } = await import("../shared/prospects.js");
  let p = await addProspect({ ...base, observation: "[PEHLE CHECK KARO: yahan ek sachchi baat likho]", phone: "", instagram: "" });
  await assert.rejects(actOnProspect(null, p.id, "sent", T0), /placeholder/);
  p = await editProspect(p.id, { observation: "Google par photos kam hain", phone: "98123 45678", notes: "Kal 4 baje" });
  assert.equal(p.phone, "9812345678");
  assert.equal(p.notes, "Kal 4 baje");
  await assert.rejects(editProspect(p.id, { phone: "12" }), /mobile/);
  await assert.rejects(editProspect(p.id, { observation: "short" }), /true thing/);
  p = await actOnProspect(null, p.id, "sent", T0);
  const r = await importProspects("A Clinic | 9000000001 | Jagiroad | website-development | Website nahi mili online\nGlow Salon | 9000000002 | Ganeshguri | website-development | Dobara wahi\nB | bad | | | x", T0);
  assert.equal(r.added, 1);
  assert.equal(r.skipped.length, 2);
  await actOnProspect(null, p.id, "replied", T0);
  const f = funnel(await listProspects(), "2026-12-15", T0);
  assert.equal(f.sent, 1);
  assert.equal(f.replied, 1);
  assert.equal(f.replyRate, 100);
  assert.equal(f.todo, 1);
});
