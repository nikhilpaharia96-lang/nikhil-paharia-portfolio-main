import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isVid } from "../../shared/intel.js";
import { sameOrigin } from "./adminAuth.js";
import { getKv } from "./intelKv.js";
import { eraseVisitor, getVisitorRecord, listLive, listVisitors } from "./intelStore.js";

/**
 * Admin-only visitor-intelligence reads. ONLY called from api/admin/[action].ts AFTER its `isAuthed` check
 * (the dispatch sits below the 401 gate; tests assert every intel-* action returns 401 without a session).
 *   GET  intel-live                        sessions active in the last 5 minutes
 *   GET  intel-visitors?limit=&offset=     visitors by last activity
 *   GET  intel-visitor?vid=                full profile: observed / voluntary / estimates kept separate
 *   POST intel-erase {vid}                 permanent erasure (same-origin required)
 */
export async function handleIntelAdmin(req: VercelRequest, res: VercelResponse, action: string) {
  const kv = getKv();
  if (!kv) return res.status(503).json({ error: "Visitor storage is not configured." });
  const q = (k: string) => String(Array.isArray(req.query[k]) ? req.query[k]![0] : req.query[k] ?? "");

  if (action === "intel-live" && req.method === "GET") return res.status(200).json({ now: Date.now(), live: await listLive(kv, Date.now()) });

  if (action === "intel-visitors" && req.method === "GET") {
    const limit = Math.min(Math.max(parseInt(q("limit"), 10) || 25, 1), 100);
    const offset = Math.max(parseInt(q("offset"), 10) || 0, 0);
    return res.status(200).json(await listVisitors(kv, limit, offset));
  }

  if (action === "intel-visitor" && req.method === "GET") {
    if (!isVid(q("vid"))) return res.status(400).json({ error: "Invalid visitor id." });
    const rec = await getVisitorRecord(kv, q("vid"));
    return rec ? res.status(200).json(rec) : res.status(404).json({ error: "Visitor not found." });
  }

  if (action === "intel-erase" && req.method === "POST") {
    if (!sameOrigin(req)) return res.status(403).json({ error: "Forbidden." });
    const vid = (req.body as { vid?: unknown } | undefined)?.vid;
    if (!isVid(vid)) return res.status(400).json({ error: "Invalid visitor id." });
    await eraseVisitor(kv, vid, Date.now());
    return res.status(200).json({ erased: true });
  }
  return res.status(404).json({ error: "Not found." });
}
