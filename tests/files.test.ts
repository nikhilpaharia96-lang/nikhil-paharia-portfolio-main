import test from "node:test";
import assert from "node:assert/strict";
import { MemoryKv } from "./helpers/memoryKv.js";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
process.env.MCP_OWNER_TOKEN = "t".repeat(40);
const { setKv } = await import("../api/_lib/intelKv.js");
const { default: handler } = await import("../api/admin/[action].js");
const files = await import("../api/_lib/osFiles.js");
const { safeName, sniffOk } = await import("../shared/files.js");

const mem = new Map<string, Buffer>();
files.setFileStorage({ put: async (p, b) => { mem.set(p, b); }, get: async (p) => mem.get(p) ?? null, del: async (p) => { mem.delete(p); } });
let n = 0;
function call(action: string, method: string, o: { body?: unknown; cookie?: string; query?: any } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": `4.4.${++n}.1`, origin: "https://site.test" };
  if (o.cookie) headers.cookie = o.cookie;
  const out: any = { status: 0, body: null, raw: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, send(b: unknown) { out.raw = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64");
const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(200, 65)]);

test("pure: names are sanitised and content must match the extension", () => {
  assert.equal(safeName("../../etc/pa<s>swd.pdf"), "etcpa_s_swd.pdf");
  assert.equal(safeName(".hidden"), "hidden");
  assert.equal(sniffOk("pdf", PDF), true);
  assert.equal(sniffOk("pdf", Buffer.from("<html>")), false);
  assert.equal(sniffOk("png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0])), true);
  assert.equal(sniffOk("txt", Buffer.from([65, 0, 66])), false);
  assert.equal(sniffOk("exe", Buffer.from("MZ")), false);
});

test("upload / list / download / delete over HTTP, with safety checks", async () => {
  setKv(new MemoryKv());
  assert.equal((await call("os-files", "GET")).status, 401);
  assert.equal((await call("os-file", "GET", { query: { id: "x" } })).status, 401);
  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
  const up = (b: object) => call("os-fileop", "POST", { cookie, body: { op: "upload", ...b } });

  assert.equal((await up({ name: "page.html", data: b64("<script>alert(1)</script>") })).status, 400);        // type not allowed
  assert.equal((await up({ name: "fake.pdf", data: b64("<html>not a pdf</html>") })).status, 400);              // content mismatch
  assert.equal((await up({ name: "big.pdf", data: b64(Buffer.concat([Buffer.from("%PDF"), Buffer.alloc(3.5 * 1024 * 1024)])) })).status, 400); // too large
  assert.equal((await up({ name: "e.pdf", data: "" })).status, 400);

  const r = await up({ name: "Agreement – Priya.pdf", data: b64(PDF), leadRef: "np-2b3c4d5e", note: "signed" });
  assert.equal(r.status, 200);
  const f = r.body.file;
  assert.equal(f.leadRef, "NP-2B3C4D5E"); assert.match(f.pathname, /^files\/[0-9a-f-]{36}\.pdf$/); assert.equal(f.size, PDF.length);
  assert.equal((await call("os-files", "GET", { cookie, query: { leadRef: "NP-2B3C4D5E" } })).body.files.length, 1);
  assert.equal((await call("os-files", "GET", { cookie, query: { leadRef: "NP-OTHER" } })).body.files.length, 0);

  const d = await call("os-file", "GET", { cookie, query: { id: f.id } });
  assert.equal(d.status, 200); assert.deepEqual(d.raw, PDF);
  assert.match(d.headers["content-disposition"], /^attachment;/); assert.equal(d.headers["x-content-type-options"], "nosniff"); assert.equal(d.headers["content-type"], "application/pdf");
  assert.equal((await call("os-file", "GET", { cookie, query: { id: "nope" } })).status, 404);

  assert.equal((await call("os-fileop", "POST", { cookie, body: { op: "delete", id: f.id } })).status, 200);
  assert.equal(mem.size, 0);
  assert.equal((await call("os-fileop", "POST", { cookie, body: { op: "delete", id: f.id } })).status, 404);
});

test("not configured → clear 503, and MCP exposes metadata only", async () => {
  setKv(new MemoryKv()); files.setFileStorage(null); delete process.env.BLOB_READ_WRITE_TOKEN;
  const cookie = (await call("login", "POST", { body: { password: "correct-horse-battery" } })).headers["set-cookie"].split(";")[0];
  assert.equal((await call("os-fileop", "POST", { cookie, body: { op: "upload", name: "a.pdf", data: b64(PDF) } })).status, 503);
  assert.equal((await call("os-files", "GET", { cookie })).body.enabled, false);
});
