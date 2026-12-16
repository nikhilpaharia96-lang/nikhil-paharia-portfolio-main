import type { VercelRequest, VercelResponse } from "@vercel/node";
import { sameOrigin } from "./adminAuth.js";
import { BookingError } from "./bookingService.js";
import {
  businessOverview, calendarItems, clientView, completeTask, createEvent, createProject, createTask, deleteEvent, deleteProject, deleteTask, listActivity, listContacts,
  listEvents, listProjects, listTasks, logActivity, logContact, updateEvent, updateProject, updateTask,
} from "./os.js";
import { istToday } from "../../shared/booking.js";
import { COMMAND_EXAMPLES, runCommand } from "./osCommand.js";

/** Business OS admin actions (all `os-*`). Called from api/admin/[action].ts AFTER the admin-session check. */
export async function handleOsAdmin(req: VercelRequest, res: VercelResponse, action: string): Promise<void> {
  if (action === "os-overview" && req.method === "GET") { res.status(200).json(await businessOverview()); return; }
  if (action === "os-tasks" && req.method === "GET") { res.status(200).json({ tasks: await listTasks() }); return; }
  if (action === "os-activity" && req.method === "GET") { res.status(200).json({ activity: await listActivity(Number(req.query.limit) || 50) }); return; }
  if (action === "os-examples" && req.method === "GET") { res.status(200).json({ examples: COMMAND_EXAMPLES }); return; }
  if (action === "os-projects" && req.method === "GET") { res.status(200).json({ projects: await listProjects() }); return; }
  if (action === "os-events" && req.method === "GET") { res.status(200).json({ events: await listEvents() }); return; }
  if (action === "os-calendar" && req.method === "GET") {
    const from = String(req.query.from ?? istToday()), to = String(req.query.to ?? istToday(Date.now() + 30 * 86_400_000));
    res.status(200).json({ from, to, items: await calendarItems(from, to) }); return;
  }
  if (action === "os-client" && req.method === "GET") { res.status(200).json(await clientView(req.query.ref)); return; }
  if (action === "os-contacts" && req.method === "GET") { res.status(200).json({ contacts: await listContacts(typeof req.query.ref === "string" ? req.query.ref : undefined) }); return; }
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
  if (action === "os-command") {
    const text = typeof b.text === "string" ? b.text : "";
    if (!text.trim()) throw new BookingError(400, "Type a command.");
    try {
      const r = await runCommand(text);
      await logActivity("command", r.intent, text.slice(0, 120));
      res.status(200).json(r);
    } catch (e) { await logActivity("command", "error", text.slice(0, 120), false); throw e; }
    return;
  }
  res.status(404).json({ error: "Not found." });
}
