import type { VercelRequest, VercelResponse } from "@vercel/node";
import { isVid } from "../../shared/intel.js";
import { sameOrigin } from "./adminAuth.js";
import { getKv } from "./intelKv.js";
import { eraseVisitor, getVisitorRecord, listLive, listVisitors } from "./intelStore.js";
import { exportLeadsCsv, getSummary, listDsr, listLeads, resolveDsr, resolveRange, updateCrm, validateCrm } from "./intelOps.js";

/**
 * Admin-only visitor-intelligence reads. ONLY called from api/admin/[action].ts AFTER its `isAuthed` check
 * (the dispatch sits below the 401 gate; tests assert every intel-* action returns 401 without a session).
 *   GET  intel-live                        sessions active in the last 5 minutes
 *   GET  intel-visitors?limit=&offset=     visitors by last activity
 *   GET  intel-visitor?vid=                full profile: observed / voluntary / estimates kept separate
 *   POST intel-erase {vid}                 permanent erasure (same-origin required)
 *   GET  intel-summary?range=today|7d|30d|90d|custom&from=&to=   anonymous aggregate analytics
 *   GET  intel-leads?limit=                lead list (score, stage, follow-ups)
 *   POST intel-lead-update {vid,status?,notes?,followUp?}        CRM fields (same-origin required)
 *   GET  intel-leads-export                CSV of permitted lead information
 *   GET  intel-dsr / POST intel-dsr-resolve {id}                 privacy requests
 * Nothing here ever contacts a visitor.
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
  if (action === "intel-summary" && req.method === "GET") {
    const range = resolveRange({ range: q("range"), from: q("from"), to: q("to") }, Date.now());
    if ("error" in range) return res.status(400).json({ error: range.error });
    return res.status(200).json(await getSummary(kv, range, Date.now()));
  }

  if (action === "intel-leads" && req.method === "GET") {
    const limit = Math.min(Math.max(parseInt(q("limit"), 10) || 60, 1), 100);
    return res.status(200).json({ leads: await listLeads(kv, { limit, now: Date.now(), withContact: true }) });
  }

  if (action === "intel-leads-export" && req.method === "GET") {
    const csv = await exportLeadsCsv(kv, Date.now());
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="leads.csv"');
    return res.status(200).send(csv);
  }

  if (action === "intel-lead-update" && req.method === "POST") {
    if (!sameOrigin(req)) return res.status(403).json({ error: "Forbidden." });
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (!isVid(b.vid)) return res.status(400).json({ error: "Invalid visitor id." });
    const v = validateCrm(b);
    if (v.ok === false) return res.status(400).json({ error: v.error });
    const r = await updateCrm(kv, b.vid, v.value, Date.now());
    if (r === "not_found") return res.status(404).json({ error: "Visitor not found." });
    if (r === "no_consent") return res.status(409).json({ error: "This visitor has withdrawn consent, so nothing can be saved about them." });
    return res.status(200).json({ ok: true });
  }

  if (action === "intel-dsr" && req.method === "GET") return res.status(200).json({ requests: await listDsr(kv) });

  if (action === "intel-dsr-resolve" && req.method === "POST") {
    if (!sameOrigin(req)) return res.status(403).json({ error: "Forbidden." });
    const ok = await resolveDsr(kv, String((req.body as { id?: unknown } | undefined)?.id ?? ""), Date.now());
    return ok ? res.status(200).json({ ok: true }) : res.status(404).json({ error: "Request not found." });
  }
  return res.status(404).json({ error: "Not found." });
}
