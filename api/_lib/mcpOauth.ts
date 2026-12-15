import crypto from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";
import { adminConfigured, passwordMatches } from "./adminAuth.js";
import { getClientIp } from "./rateLimit.js";
import { claimOnce, incrWindow } from "./visitStore.js";

/**
 * Minimal OAuth 2.1 (authorization-code + PKCE S256, public clients, dynamic client registration) so the Claude app /
 * ChatGPT can connect to the OWNER MCP endpoint (/mcp/owner) by signing in with the admin password. Stateless: clients,
 * codes and tokens are HMAC-signed blobs, so no database is needed. The signing key mixes in ADMIN_PASSWORD, so changing the
 * password revokes every token. Lives inside the single admin function (Vercel Hobby 12-function limit).
 */

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sha = (s: string) => crypto.createHash("sha256").update(s).digest();
const key = () => sha(`mcp-oauth:${process.env.ADMIN_SESSION_SECRET}:${process.env.ADMIN_PASSWORD}`);

type Claims = { t: "client" | "code" | "access" | "refresh"; exp: number; [k: string]: unknown };
export function sign(c: Claims): string {
  const p = b64(JSON.stringify(c));
  return `${p}.${b64(crypto.createHmac("sha256", key()).update(p).digest())}`;
}
export function verify(token: string | undefined, type: Claims["t"], now = Date.now()): Claims | null {
  if (!token || !adminConfigured()) return null;
  const [p, s] = token.split(".");
  if (!p || !s) return null;
  const want = crypto.createHmac("sha256", key()).update(p).digest();
  let got: Buffer;
  try { got = Buffer.from(s, "base64url"); } catch { return null; }
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  try {
    const c = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Claims;
    return c.t === type && typeof c.exp === "number" && c.exp > now ? c : null;
  } catch { return null; }
}
export const oauthAccessValid = (token: string | undefined) => verify(token, "access") !== null;

const ACCESS_TTL = 3600_000, REFRESH_TTL = 30 * 86_400_000, CODE_TTL = 120_000, CLIENT_TTL = 365 * 86_400_000;

export function origin(req: VercelRequest): string {
  const h = (k: string) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; };
  const host = h("x-forwarded-host") || h("host") || "localhost";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}
export const resourceMetadataUrl = (req: VercelRequest) => `${origin(req)}/.well-known/oauth-protected-resource/mcp/owner`;

/**
 * The login form posts to our own page. Browsers differ on the Origin header for form posts (some send "null", some omit it,
 * and the host can arrive via x-forwarded-host), so accept a matching host, or a missing/"null" Origin unless the browser says
 * the request is cross-site. The admin password is still required, so this is only defence in depth.
 */
function formFromUs(req: VercelRequest): boolean {
  const h = (k: string) => { const v = req.headers[k]; return Array.isArray(v) ? v[0] : v; };
  if ((h("sec-fetch-site") ?? "") === "cross-site") return false;
  const o = h("origin");
  if (!o || o === "null") return true;
  try { const host = new URL(o).host; return host === h("host") || host === h("x-forwarded-host"); } catch { return false; }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const asObj = (b: unknown): Record<string, unknown> => {
  if (typeof b === "string") { try { return JSON.parse(b); } catch { return Object.fromEntries(new URLSearchParams(b)); } }
  return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
};
const s = (v: unknown, max = 600) => (typeof v === "string" ? v.slice(0, max) : "");
const redirectOk = (u: string) => {
  try { const x = new URL(u); return x.protocol === "https:" || (x.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(x.hostname)); } catch { return false; }
};

function cors(res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, MCP-Protocol-Version");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
}
const oerr = (res: VercelResponse, status: number, error: string, description: string) => res.status(status).json({ error, error_description: description });

function page(res: VercelResponse, status: number, html: string) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https: http:; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Referrer-Policy", "same-origin");
  res.status(status).send(html);
}

function loginPage(p: Record<string, string>, clientName: string, error = "") {
  const hidden = ["client_id", "redirect_uri", "state", "code_challenge", "code_challenge_method"].map((k) => `<input type="hidden" name="${k}" value="${esc(p[k] ?? "")}">`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Authorise access</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef4ff;font:16px/1.5 system-ui,sans-serif;color:#0f172a}form{width:min(92vw,380px);background:#fff;border-radius:24px;padding:28px;box-shadow:0 20px 50px #1e3a8a22}h1{font-size:20px;margin:0 0 6px}p{margin:0 0 14px;color:#475569;font-size:14px}ul{margin:0 0 16px;padding-left:18px;font-size:14px;color:#334155}input[type=password]{width:100%;box-sizing:border-box;padding:12px 14px;border:1px solid #cbd5e1;border-radius:12px;font-size:16px}button{margin-top:14px;width:100%;padding:12px;border:0;border-radius:999px;background:#1d4ed8;color:#fff;font-weight:700;font-size:16px}.e{color:#be123c;font-size:14px;margin:10px 0 0}</style></head><body>
<form method="post" action="/oauth/authorize">${hidden}<h1>Authorise ${esc(clientName || "an app")}</h1>
<p>This app is asking for <b>full owner access</b> to Nikhil Paharia's portfolio admin:</p>
<ul><li>read all leads, payments and visitors</li><li>change lead status, follow-ups and notes</li><li>record received payments</li></ul>
<input type="password" name="password" placeholder="Admin password" autocomplete="current-password" autofocus required>
${error ? `<div class="e">${esc(error)}</div>` : ""}<button type="submit">Allow access</button>
<p style="margin-top:14px;font-size:12px">Only continue if you started this connection yourself.</p></form></body></html>`;
}

export async function handleOauth(req: VercelRequest, res: VercelResponse, action: string): Promise<void> {
  cors(res);
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") { res.status(204).end(); return; }
  const base = origin(req);

  if (action === "oauth-resource" && req.method === "GET") {
    res.status(200).json({ resource: `${base}/mcp/owner`, authorization_servers: [base], bearer_methods_supported: ["header"], scopes_supported: ["owner"], resource_name: "Nikhil Paharia — owner tools" });
    return;
  }
  if (action === "oauth-meta" && req.method === "GET") {
    res.status(200).json({
      issuer: base, authorization_endpoint: `${base}/oauth/authorize`, token_endpoint: `${base}/oauth/token`, registration_endpoint: `${base}/oauth/register`,
      response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"], code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"], scopes_supported: ["owner"],
    });
    return;
  }
  if (!adminConfigured()) { oerr(res, 503, "server_error", "Admin access is not configured."); return; }
  const ipKey = crypto.createHash("sha256").update(getClientIp(req)).digest("hex").slice(0, 24);

  if (action === "oauth-register" && req.method === "POST") {
    if ((await incrWindow(`mcp-reg:${ipKey}`, 3600)) > 20) { oerr(res, 429, "temporarily_unavailable", "Too many registrations."); return; }
    const b = asObj(req.body);
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === "string") : [];
    if (!uris.length || uris.length > 5 || !uris.every((u) => u.length <= 400 && redirectOk(u))) { oerr(res, 400, "invalid_redirect_uri", "Provide 1–5 https (or localhost) redirect URIs."); return; }
    const name = s(b.client_name, 80);
    res.status(201).json({
      client_id: sign({ t: "client", exp: Date.now() + CLIENT_TTL, r: uris, n: name }), client_id_issued_at: Math.floor(Date.now() / 1000), redirect_uris: uris,
      client_name: name || undefined, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: "owner",
    });
    return;
  }

  if (action === "oauth-authorize") {
    const q = req.method === "GET" ? (req.query as Record<string, unknown>) : asObj(req.body);
    const p: Record<string, string> = { client_id: s(q.client_id, 2000), redirect_uri: s(q.redirect_uri, 500), state: s(q.state, 500), code_challenge: s(q.code_challenge, 128), code_challenge_method: s(q.code_challenge_method, 10) };
    const client = verify(p.client_id, "client");
    // Never redirect to an unregistered URI — show the error on our own page instead.
    if (!client || !Array.isArray(client.r) || !client.r.includes(p.redirect_uri)) { page(res, 400, "<p style='font:16px system-ui;padding:24px'>This connection request is invalid or expired. Start again from the app.</p>"); return; }
    const back = (params: Record<string, string>) => { const u = new URL(p.redirect_uri); for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v); if (p.state) u.searchParams.set("state", p.state); res.setHeader("Location", u.toString()); res.status(302).end(); };
    if (q.response_type !== undefined && q.response_type !== "code" && req.method === "GET") { back({ error: "unsupported_response_type" }); return; }
    if (p.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) { back({ error: "invalid_request", error_description: "PKCE S256 is required" }); return; }
    const name = typeof client.n === "string" ? client.n : "";

    if (req.method === "GET") { page(res, 200, loginPage(p, name)); return; }
    if (req.method !== "POST") { res.status(405).end(); return; }
    if (!formFromUs(req)) { page(res, 403, "Request blocked — open the sign-in page again from the app and retry."); return; }
    if ((await incrWindow(`mcp-oauth-login:${ipKey}`, 900)) > 5 || (await incrWindow("mcp-oauth-login:global", 3600)) > 60) { page(res, 429, loginPage(p, name, "Too many attempts. Try again in 15 minutes.")); return; }
    if (!passwordMatches(s(q.password, 200))) { await new Promise((r) => setTimeout(r, 500)); page(res, 401, loginPage(p, name, "Incorrect password.")); return; }
    back({ code: sign({ t: "code", exp: Date.now() + CODE_TTL, c: p.client_id, u: p.redirect_uri, ch: p.code_challenge, n: crypto.randomBytes(8).toString("hex") }) });
    return;
  }

  if (action === "oauth-token" && req.method === "POST") {
    if ((await incrWindow(`mcp-token:${ipKey}`, 60)) > 30) { oerr(res, 429, "temporarily_unavailable", "Too many requests."); return; }
    const b = asObj(req.body);
    const issue = () => ({
      access_token: sign({ t: "access", exp: Date.now() + ACCESS_TTL }), token_type: "Bearer", expires_in: ACCESS_TTL / 1000,
      refresh_token: sign({ t: "refresh", exp: Date.now() + REFRESH_TTL, n: crypto.randomBytes(8).toString("hex") }), scope: "owner",
    });
    if (b.grant_type === "authorization_code") {
      const code = verify(s(b.code, 2000), "code");
      const verifier = s(b.code_verifier, 200);
      if (!code || code.c !== b.client_id || code.u !== b.redirect_uri) { oerr(res, 400, "invalid_grant", "Invalid or expired code."); return; }
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || b64(sha(verifier)) !== code.ch) { oerr(res, 400, "invalid_grant", "PKCE verification failed."); return; }
      if (!(await claimOnce(`mcp-code:${b64(sha(String(b.code))).slice(0, 32)}`, 180))) { oerr(res, 400, "invalid_grant", "Code already used."); return; }
      res.status(200).json(issue()); return;
    }
    if (b.grant_type === "refresh_token") {
      if (!verify(s(b.refresh_token, 2000), "refresh")) { oerr(res, 400, "invalid_grant", "Invalid or expired refresh token."); return; }
      res.status(200).json(issue()); return;
    }
    oerr(res, 400, "unsupported_grant_type", "Use authorization_code or refresh_token."); return;
  }

  res.status(404).json({ error: "Not found." });
}
