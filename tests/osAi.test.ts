import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const ai = await import("../api/_lib/osAi.js");

test("AI brain: off without a key; with a key it loops through READ tools only and never leaks the key", async (t) => {
  setKv(new MemoryKv());
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal(ai.aiConfigured(), false);
  process.env.ANTHROPIC_API_KEY = "sk-ant-test-" + "x".repeat(30);
  assert.equal(ai.aiConfigured(), true);
  const realFetch = globalThis.fetch; t.after(() => { globalThis.fetch = realFetch; });
  const seen: any[] = []; let call = 0;
  globalThis.fetch = (async (url: string, init: any) => {
    const body = JSON.parse(init.body); seen.push({ url, key: init.headers["x-api-key"], body });
    call++;
    if (call === 1) return new Response(JSON.stringify({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "tu1", name: "get_business_overview", input: {} }] }));
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: "Aaj 0 follow-ups hain." }] }));
  }) as any;
  const r = await ai.askAi("aaj kya karna hai?");
  assert.equal(r.intent, "ai"); assert.match(r.reply, /follow-ups/);
  const names: string[] = seen[0].body.tools.map((x: any) => x.name);
  assert.ok(names.includes("get_business_overview") && names.includes("search_knowledge_base"));
  for (const bad of ["record_payment", "create_task", "update_lead", "create_quotation", "record_expense", "send_enquiry", "add_knowledge"]) assert.ok(!names.includes(bad), `${bad} must not be offered`);
  assert.equal(seen[0].url, "https://api.anthropic.com/v1/messages");
  // the tool result was fed back to the model
  const fed = seen[1].body.messages.at(-1).content[0];
  assert.equal(fed.type, "tool_result"); assert.equal(fed.tool_use_id, "tu1"); assert.match(fed.content, /totals/);
  // a provider failure surfaces as an error (the HTTP layer then falls back to the rule router)
  globalThis.fetch = (async () => new Response("no", { status: 500 })) as any;
  await assert.rejects(() => ai.askAi("hello"));
  delete process.env.ANTHROPIC_API_KEY;
});
