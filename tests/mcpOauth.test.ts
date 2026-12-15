import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
process.env.ADMIN_PASSWORD = "correct-horse-battery";
process.env.ADMIN_SESSION_SECRET = "s".repeat(40);
const { default: handler } = await import("../api/admin/[action].js");

let n = 0;
function call(action: string, method: string, o: { body?: unknown; query?: Record<string, string>; auth?: string; ip?: string; origin?: string } = {}) {
  const headers: Record<string, string> = { host: "site.test", "x-forwarded-for": o.ip ?? `7.7.${++n}.1`, origin: o.origin ?? "https://site.test" };
  if (o.auth) headers.authorization = o.auth;
  const out: { status: number; body: any; headers: Record<string, string> } = { status: 0, body: null, headers: {} };
  const res: any = { setHeader: (k: string, v: string) => (out.headers[k.toLowerCase()] = v), status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; }, send(b: unknown) { out.body = b; return this; }, end() { return this; } };
  return handler({ method, query: { action, ...(o.query ?? {}) }, headers, body: o.body } as any, res).then(() => out);
}
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const verifier = crypto.randomBytes(32).toString("base64url");
const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");

async function flow() {
  const reg = await call("oauth-register", "POST", { body: { redirect_uris: [REDIRECT], client_name: "Claude" } });
  assert.equal(reg.status, 201);
  const client_id = reg.body.client_id as string;
  const form = { client_id, redirect_uri: REDIRECT, state: "xyz", code_challenge: challenge, code_challenge_method: "S256" };
  return { client_id, form };
}

test("OAuth: metadata + owner endpoint challenges unauthenticated clients", async () => {
  const meta = await call("oauth-meta", "GET");
  assert.equal(meta.body.code_challenge_methods_supported[0], "S256");
  assert.equal(meta.body.registration_endpoint, "https://site.test/oauth/register");
  const res = await call("oauth-resource", "GET");
  assert.equal(res.body.resource, "https://site.test/mcp/owner");
  const m = await call("mcp", "POST", { query: { tier: "owner" }, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  assert.equal(m.status, 401);
  assert.match(m.headers["www-authenticate"], /resource_metadata="https:\/\/site\.test\/\.well-known\/oauth-protected-resource\/mcp\/owner"/);
});

test("OAuth: register validates redirect URIs", async () => {
  assert.equal((await call("oauth-register", "POST", { body: { redirect_uris: ["http://evil.com/cb"] } })).status, 400);
  assert.equal((await call("oauth-register", "POST", { body: {} })).status, 400);
});

test("OAuth: full flow — password login, PKCE token, owner tools, refresh, replay blocked", async () => {
  const { client_id, form } = await flow();
  const page = await call("oauth-authorize", "GET", { query: form });
  assert.equal(page.status, 200);
  assert.match(String(page.body), /Admin password/);
  assert.equal(page.headers["x-frame-options"], "DENY");

  assert.equal((await call("oauth-authorize", "POST", { body: { ...form, password: "wrong" } })).status, 401);
  assert.equal((await call("oauth-authorize", "POST", { body: { ...form, password: "correct-horse-battery" }, origin: "https://evil.com" })).status, 403);
  const ok = await call("oauth-authorize", "POST", { body: { ...form, password: "correct-horse-battery" } });
  assert.equal(ok.status, 302);
  const loc = new URL(ok.headers.location);
  assert.equal(loc.origin + loc.pathname, REDIRECT);
  assert.equal(loc.searchParams.get("state"), "xyz");
  const code = loc.searchParams.get("code")!;

  const bad = await call("oauth-token", "POST", { body: { grant_type: "authorization_code", code, client_id, redirect_uri: REDIRECT, code_verifier: "a".repeat(50) } });
  assert.equal(bad.status, 400); // wrong PKCE verifier
  const tok = await call("oauth-token", "POST", { body: { grant_type: "authorization_code", code, client_id, redirect_uri: REDIRECT, code_verifier: verifier } });
  assert.equal(tok.status, 200);
  assert.equal(tok.body.token_type, "Bearer");
  assert.equal((await call("oauth-token", "POST", { body: { grant_type: "authorization_code", code, client_id, redirect_uri: REDIRECT, code_verifier: verifier } })).status, 400); // replay

  const list = await call("mcp", "POST", { query: { tier: "owner" }, auth: `Bearer ${tok.body.access_token}`, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  assert.ok(list.body.result.tools.some((t: any) => t.name === "list_leads"));
  const bogus = await call("mcp", "POST", { query: { tier: "owner" }, auth: "Bearer abc.def", body: { jsonrpc: "2.0", id: 1, method: "tools/list" } });
  assert.equal(bogus.status, 401);

  const ref = await call("oauth-token", "POST", { body: { grant_type: "refresh_token", refresh_token: tok.body.refresh_token } });
  assert.equal(ref.status, 200);
  assert.equal((await call("oauth-token", "POST", { body: { grant_type: "refresh_token", refresh_token: tok.body.access_token } })).status, 400); // access ≠ refresh
});

test("OAuth: unregistered redirect URI never redirects; PKCE is mandatory", async () => {
  const { form } = await flow();
  const evil = await call("oauth-authorize", "GET", { query: { ...form, redirect_uri: "https://evil.com/cb" } });
  assert.equal(evil.status, 400);
  assert.ok(!evil.headers.location);
  const nopkce = await call("oauth-authorize", "GET", { query: { ...form, code_challenge: "" } });
  assert.equal(nopkce.status, 302);
  assert.match(nopkce.headers.location, /error=invalid_request/);
});
