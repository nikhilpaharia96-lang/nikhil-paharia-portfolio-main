import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sameOrigin } from "./adminAuth.js";
import { BookingError } from "./bookingService.js";
import {
  businessOverview, calendarItems, clientView, completeTask, createEvent, createProject, createTask, deleteEvent, deleteProject, deleteTask, listActivity, listContacts,
  listEvents, listProjects, listTasks, logActivity, logContact, updateEvent, updateProject, updateTask,
} from "./os.js";
import { istToday } from "../../shared/booking.js";
import { EXPENSE_CATEGORIES } from "../../shared/finance.js";
import { deleteFile, downloadFile, filesConfigured, listFiles, uploadFile } from "./osFiles.js";
import { aiConfigured, askAi } from "./osAi.js";
import { decide, listApprovals } from "./osApprovals.js";
import { campaignReport, conversionReport, createCampaign, deleteCampaign, deleteKb, listKb, revenueAnalytics, saveKb, updateCampaign } from "./osMarketing.js";
import { createExpense, deleteDoc, deleteExpense, deleteQuote, financeSummary, importLocal, listDocs, listExpenses, listPayments, listQuotes, nextQuoteNumber, saveDoc, saveQuote, updateExpense } from "./osFinance.js";
import { COMMAND_EXAMPLES, runCommand } from "./osCommand.js";

/** Business OS admin actions (all `os-*`). Called from api/admin/[action].ts AFTER the admin-session check. */
export async function handleOsAdmin(req: VercelRequest, res: VercelResponse, action: string): Promise<void> {
  if (action === "os-overview" && req.method === "GET") { res.status(200).json(await businessOverview()); return; }
  if (action === "os-tasks" && req.method === "GET") { res.status(200).json({ tasks: await listTasks() }); return; }
  if (action === "os-approvals" && req.method === "GET") { res.status(200).json({ approvals: await listApprovals() }); return; }
  if (action === "os-activity" && req.method === "GET") { res.status(200).json({ activity: await listActivity(Number(req.query.limit) || 50) }); return; }
  if (action === "os-examples" && req.method === "GET") { res.status(200).json({ examples: COMMAND_EXAMPLES, ai: aiConfigured() }); return; }
  if (action === "os-projects" && req.method === "GET") { res.status(200).json({ projects: await listProjects() }); return; }
  if (action === "os-events" && req.method === "GET") { res.status(200).json({ events: await listEvents() }); return; }
  if (action === "os-calendar" && req.method === "GET") {
    const from = String(req.query.from ?? istToday()), to = String(req.query.to ?? istToday(Date.now() + 30 * 86_400_000));
    res.status(200).json({ from, to, items: await calendarItems(from, to) }); return;
  }
  if (action === "os-client" && req.method === "GET") { res.status(200).json(await clientView(req.query.ref)); return; }
  if (action === "os-contacts" && req.method === "GET") { res.status(200).json({ contacts: await listContacts(typeof req.query.ref === "string" ? req.query.ref : undefined) }); return; }
  if (action === "os-finance" && req.method === "GET") {
    const today = istToday(), from = String(req.query.from ?? today.slice(0, 4) + "-01-01"), to = String(req.query.to ?? today);
    res.status(200).json({ report: await financeSummary(from, to), categories: EXPENSE_CATEGORIES }); return;
  }
  if (action === "os-expenses" && req.method === "GET") { res.status(200).json({ expenses: await listExpenses(), categories: EXPENSE_CATEGORIES }); return; }
  if (action === "os-payments" && req.method === "GET") { res.status(200).json({ payments: await listPayments(typeof req.query.from === "string" ? req.query.from : undefined, typeof req.query.to === "string" ? req.query.to : undefined) }); return; }
  if (action === "os-quotes" && req.method === "GET") { res.status(200).json({ quotes: await listQuotes(), next: await nextQuoteNumber() }); return; }
  if (action === "os-docs" && req.method === "GET") { res.status(200).json({ docs: await listDocs() }); return; }
  if (action === "os-campaigns" && req.method === "GET") { res.status(200).json(await campaignReport()); return; }
  if (action === "os-analytics" && req.method === "GET") {
    const q = (k: string) => (typeof req.query[k] === "string" ? String(req.query[k]) : undefined);
    res.status(200).json({ conversion: await conversionReport(q("from"), q("to")), revenue: await revenueAnalytics() }); return;
  }
  if (action === "os-files" && req.method === "GET") {
    const q = (k: string) => (typeof req.query[k] === "string" ? String(req.query[k]) : undefined);
    res.status(200).json({ files: await listFiles({ leadRef: q("leadRef"), projectId: q("projectId") }), enabled: filesConfigured() }); return;
  }
  if (action === "os-file" && req.method === "GET") {
    const { meta, bytes } = await downloadFile(req.query.id);
    res.setHeader("Content-Type", meta.type);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Cache-Control", "private, no-store");
    res.status(200).send(bytes); return;
  }
  if (action === "os-kb" && req.method === "GET") { res.status(200).json({ entries: await listKb() }); return; }
  if (req.method !== "POST") { res.status(404).json({ error: "Not found." }); return; }
  if (!sameOrigin(req)) { res.status(403).json({ error: "Forbidden." }); return; }
  const b = (req.body ?? {}) as Record<string, unknown>;

  if (action === "os-task") {
    const op = b.op;
    if (op === "create") { const t = await createTask(b); await logActivity("admin", "task.create", `Task: ${t.title}`); res.status(200).json({ task: t }); return; }
    if (op === "update") { const t = await updateTask(b.id, b); await logActivity("admin", "task.update", `Task: ${t.title}${t.done ? " (done)" : ""}`); res.status(200).json({ task: t }); return; }
    if (op === "complete") { const t = await completeTask(b.id); await logActivity("admin", "task.complete", `Done: ${t.title}`); res.status(200).json({ task: t }); return; }
    if (op === "delete") { await deleteTask(b.id); await logActivity("admin", "task.delete", "Deleted a task"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown task operation.");
  }
  if (action === "os-contact") {
    const c = await logContact(b); await logActivity("admin", "contact.log", `${c.channel} · ${c.leadRef}`); res.status(200).json({ contact: c }); return;
  }
  if (action === "os-project") {
    const op = b.op;
    if (op === "create") { const p = await createProject(b); await logActivity("admin", "project.create", `Project: ${p.title}`); res.status(200).json({ project: p }); return; }
    if (op === "update") { const p = await updateProject(b.id, b); await logActivity("admin", "project.update", `Project: ${p.title}`); res.status(200).json({ project: p }); return; }
    if (op === "delete") { await deleteProject(b.id); await logActivity("admin", "project.delete", "Deleted a project"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown project operation.");
  }
  if (action === "os-event") {
    const op = b.op;
    if (op === "create") { const e = await createEvent(b); await logActivity("admin", "event.create", `Event: ${e.title}`); res.status(200).json({ event: e }); return; }
    if (op === "update") { const e = await updateEvent(b.id, b); res.status(200).json({ event: e }); return; }
    if (op === "delete") { await deleteEvent(b.id); await logActivity("admin", "event.delete", "Deleted an event"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown event operation.");
  }
  if (action === "os-expense") {
    const op = b.op;
    if (op === "create") { const e = await createExpense(b); await logActivity("admin", "expense.create", `Expense ₹${e.amount} · ${e.category}`); res.status(200).json({ expense: e }); return; }
    if (op === "update") { const e = await updateExpense(b.id, b); await logActivity("admin", "expense.update", `Expense ₹${e.amount} · ${e.category}`); res.status(200).json({ expense: e }); return; }
    if (op === "delete") { await deleteExpense(b.id); await logActivity("admin", "expense.delete", "Deleted an expense"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown expense operation.");
  }
  if (action === "os-quote") {
    if (b.op === "save") { const q = await saveQuote(b.quotation); await logActivity("admin", "quotation.save", `${q.number} · ${q.status}`); res.status(200).json({ quotation: q }); return; }
    if (b.op === "delete") { await deleteQuote(b.number); await logActivity("admin", "quotation.delete", `Deleted ${String(b.number).slice(0, 30)}`); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown quotation operation.");
  }
  if (action === "os-doc") {
    if (b.op === "save") { const d = await saveDoc(b.doc); await logActivity("admin", "document.save", `${d.type} ${d.number || d.business}`); res.status(200).json({ ok: true }); return; }
    if (b.op === "delete") { await deleteDoc(b.id); await logActivity("admin", "document.delete", "Deleted a document"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown document operation.");
  }
  if (action === "os-approval") {
    if (b.op !== "approve" && b.op !== "reject") throw new BookingError(400, "Unknown approval operation.");
    res.status(200).json({ approval: await decide(b.id, b.op === "approve") }); return;
  }
  if (action === "os-fileop") {
    if (b.op === "upload") { const m = await uploadFile(b); await logActivity("admin", "file.upload", `${m.name} (${Math.round(m.size / 1024)} KB)`); res.status(200).json({ file: m }); return; }
    if (b.op === "delete") { const m = await deleteFile(b.id); await logActivity("admin", "file.delete", `Deleted ${m.name}`); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown file operation.");
  }
  if (action === "os-campaign") {
    const op = b.op;
    if (op === "create") { const c = await createCampaign(b); await logActivity("admin", "campaign.create", `Campaign: ${c.name}`); res.status(200).json({ campaign: c }); return; }
    if (op === "update") { const c = await updateCampaign(b.id, b); await logActivity("admin", "campaign.update", `Campaign: ${c.name}`); res.status(200).json({ campaign: c }); return; }
    if (op === "delete") { await deleteCampaign(b.id); await logActivity("admin", "campaign.delete", "Deleted a campaign"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown campaign operation.");
  }
  if (action === "os-kbnote") {
    if (b.op === "save") { const e = await saveKb(b); await logActivity("admin", "kb.save", `Note: ${e.title}`); res.status(200).json({ entry: e }); return; }
    if (b.op === "delete") { await deleteKb(b.id); await logActivity("admin", "kb.delete", "Deleted a note"); res.status(200).json({ deleted: true }); return; }
    throw new BookingError(400, "Unknown note operation.");
  }
  if (action === "os-import") { const r = await importLocal(b.quotes, b.docs); await logActivity("admin", "import", `Imported ${r.quotes} quotations, ${r.docs} documents`); res.status(200).json(r); return; }
  if (action === "os-command") {
    const text = typeof b.text === "string" ? b.text : "";
    if (!text.trim()) throw new BookingError(400, "Type a command.");
    try {
      let r;
      if (aiConfigured()) {
        try { r = await askAi(text); }
        catch (e) { if (e instanceof BookingError) throw e; r = await runCommand(text); r.reply = `(AI is unavailable right now — quick answer instead.) ${r.reply}`; }
      } else r = await runCommand(text);
      await logActivity("command", r.intent, text.slice(0, 120));
      res.status(200).json(r);
    } catch (e) { await logActivity("command", "error", text.slice(0, 120), false); throw e; }
    return;
  }
  res.status(404).json({ error: "Not found." });
}
