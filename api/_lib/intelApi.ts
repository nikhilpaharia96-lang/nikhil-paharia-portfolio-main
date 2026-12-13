import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createHash, randomBytes } from "node:crypto";
import { isVid, validateCollect, validateConsent, validateProfile } from "../../shared/intel.js";
import { getKv, type Kv } from "./intelKv.js";
import { collect, dayOf, eraseVisitor, recordConsent, saveProfile } from "./intelStore.js";
import { accessData, submitDsr, validateDsr } from "./intelOps.js";
import { checkRateLimit, getClientIp } from "./rateLimit.js";
import { isBotUserAgent } from "./visitor.js";

/**
 * Public write-only operations of the visitor-intelligence feature, reached through POST /api/visit with an `op` field
 * (the project is already at Vercel Hobby's 12-function limit, so no new function file is added).
 *
 *   collect  — batched events + heartbeat (needs a current analytics consent record, enforced here on the server)
 *   consent  — record / change / withdraw consent; withdrawal deletes the data it covered
 *   profile  — save the optional questionnaire (needs personalization consent)
 *   erase    — delete everything about this visitor id
 *   access   — the visitor's OWN data, for the holder of the secret 128-bit id only (their right of access)
 *   dsr      — a request for access / correction / deletion from someone who no longer has the browser id; queued for a human to verify
 *
 * The only public read is `access`, which answers solely to the secret visitor id, is rate-limited and never cached.
 * Everything else about visitors (lists, profiles, analytics, leads) exists only behind the admin session.
 * `INTEL_ENABLED=false` switches the whole feature off.
 */

const MAX_BODY_BYTES = 8192;
const DAILY_SALT = randomBytes(16).toString("hex"); // per-instance; only used for short-lived rate-limit keys
const LIMITS_PER_MIN: Record<string, number> = { collect: 90, consent: 10, profile: 8, erase: 5, access: 5, dsr: 3 };

const header = (req: VercelRequest, name: string): string | undefined => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
};

/** Durable per-IP limiter for the low-frequency, high-impact operations. Stores only a salted hash, for ~2 minutes. */
async function durableAllowed(kv: Kv, op: string, ip: string, limit: number): Promise<boolean> {
  const bucket = Math.floor(Date.now() / 60_000);
  const key = `ai:rl:${op}:${bucket}:${createHash("sha256").update(`${DAILY_SALT}|${ip}`).digest("hex").slice(0, 20)}`;
  const [n] = await kv.exec([["INCR", key], ["EXPIRE", key, 120]]);
  return Number(n) <= limit;
}

const positiveInt = (v: string | undefined) => (Number(v) > 0 ? Math.floor(Number(v)) : undefined);

export async function handleIntelOp(
  req: VercelRequest,
  res: VercelResponse,
  body: Record<string, unknown>,
  opts: { ownHosts: string[]; now?: number },
) {
  if (process.env.INTEL_ENABLED === "false") return res.status(204).end();
  const kv = getKv();
  if (!kv) return res.status(503).json({ error: "unavailable" });

  const op = String(body.op);
  if (!Object.prototype.hasOwnProperty.call(LIMITS_PER_MIN, op)) return res.status(400).json({ error: "Unknown operation." });
  if (JSON.stringify(body).length > MAX_BODY_BYTES) return res.status(413).json({ error: "Payload too large." });

  const ua = header(req, "user-agent");
  if (isBotUserAgent(ua)) return res.status(202).json({ ok: true }); // bots get silent success, nothing is stored

  const ip = getClientIp(req);
  const mem = checkRateLimit(`intel:${op}:${ip}`, { limit: LIMITS_PER_MIN[op], windowMs: 60_000 });
  if (!mem.allowed) {
    res.setHeader("Retry-After", String(mem.retryAfterSeconds));
    return res.status(429).json({ error: "Too many requests." });
  }

  const now = opts.now ?? Date.now();
  try {
    if (op !== "collect" && !(await durableAllowed(kv, op, ip, LIMITS_PER_MIN[op]))) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({ error: "Too many requests." });
    }

    if (op === "collect") {
      const v = validateCollect(body);
      if (v.ok === false) return res.status(400).json({ error: v.error });
      const r = await collect(kv, {
        ...v.value, ua: ua ?? "", now, ownHosts: opts.ownHosts, maxEventsPerDay: positiveInt(process.env.INTEL_MAX_EVENTS_PER_DAY),
        geo: { country: header(req, "x-vercel-ip-country"), region: header(req, "x-vercel-ip-country-region"), city: header(req, "x-vercel-ip-city") },
      });
      if (r.status === "ok") return res.status(200).json({ ok: true, accepted: r.accepted, duplicates: r.duplicates, rejected: v.value.rejected });
      if (r.status === "consent_required") return res.status(403).json({ error: "consent_required" });
      if (r.status === "limited") return res.status(429).json({ error: "Limit reached." });
      return res.status(409).json({ error: "Session conflict." });
    }

    if (op === "consent") {
      const v = validateConsent(body);
      if (v.ok === false) return res.status(400).json({ error: v.error });
      const r = await recordConsent(kv, { ...v.value, now, maxNewPerDay: positiveInt(process.env.INTEL_MAX_NEW_VISITORS_PER_DAY) });
      if (r.status === "capacity") return res.status(503).json({ error: "unavailable" });
      return res.status(200).json({ ok: true, status: r.status });
    }

    if (op === "profile") {
      if (!isVid(body.vid)) return res.status(400).json({ error: "Invalid visitor id." });
      const p = validateProfile(body.profile);
      if (p.ok === false) return res.status(400).json({ error: p.error });
      const r = await saveProfile(kv, body.vid, p.value, now);
      if (r.status === "consent_required") return res.status(403).json({ error: "consent_required" });
      return res.status(200).json({ ok: true, status: r.status });
    }

    if (op === "access") {
      if (!isVid(body.vid)) return res.status(400).json({ error: "Invalid visitor id." });
      const data = await accessData(kv, body.vid);
      res.setHeader("Cache-Control", "no-store");
      return data ? res.status(200).json({ ok: true, data }) : res.status(404).json({ error: "No data is stored for this browser." });
    }

    if (op === "dsr") {
      const v = validateDsr(body);
      if (v.ok === false) return res.status(400).json({ error: v.error });
      const [n] = await kv.exec([["INCR", `ai:cap:dsr:${dayOf(now)}`], ["EXPIRE", `ai:cap:dsr:${dayOf(now)}`, 2 * 86_400]]);
      if (Number(n) > 100) return res.status(503).json({ error: "unavailable" });
      const r = await submitDsr(kv, v.value, now);
      return r === "ok" ? res.status(200).json({ ok: true }) : res.status(503).json({ error: "unavailable" });
    }

    // erase — the vid is a 128-bit secret held only by that browser; knowing it is the proof of ownership.
    if (!isVid(body.vid)) return res.status(400).json({ error: "Invalid visitor id." });
    await eraseVisitor(kv, body.vid, now);
    return res.status(200).json({ ok: true }); // same answer whether or not anything existed
  } catch (err) {
    console.error("Intel error:", err instanceof Error ? err.message : "unknown");
    return res.status(503).json({ error: "unavailable" });
  }
}
