import crypto from "node:crypto";
import { istToday, normalizePhone } from "../../shared/booking.js";
import { isServiceSlug } from "../../shared/servicePricing.js";
import {
  MAX_SENDS, PROSPECT_ACTIONS, hasPlaceholder, PROSPECT_KINDS, PROSPECT_LANGS, type Prospect, type ProspectAction,
} from "../../shared/prospects.js";
import { createManualLead } from "./adminService.js";
import { BookingError } from "./bookingService.js";
import type { BookingStore } from "./bookingStore.js";
import { getKv, type Kv } from "./intelKv.js";

const KEY = "pr:prospects";
const MAX_PROSPECTS = 1000;

function kv(): Kv {
  const k = getKv();
  if (!k) throw new BookingError(503, "The Clients list needs the Upstash database.");
  return k;
}

const clean = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

export async function listProspects(): Promise<Prospect[]> {
  const [raw] = await kv().exec([["HGETALL", KEY]]);
  const flat = (raw ?? []) as string[];
  const out: Prospect[] = [];
  for (let i = 1; i < flat.length; i += 2) out.push(JSON.parse(flat[i]) as Prospect);
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function get(id: unknown): Promise<Prospect> {
  const [raw] = await kv().exec([["HGET", KEY, clean(id, 64)]]);
  if (!raw) throw new BookingError(404, "Not found in the Clients list.");
  return JSON.parse(raw as string) as Prospect;
}

const put = (p: Prospect) => kv().exec([["HSET", KEY, p.id, JSON.stringify(p)]]);

export async function addProspect(input: Record<string, unknown>, now = Date.now()): Promise<Prospect> {
  const name = clean(input.name, 80);
  if (name.length < 2) throw new BookingError(400, "Enter the name.");
  const rawPhone = clean(input.phone, 20);
  const phone = normalizePhone(rawPhone);
  if (rawPhone && !phone) throw new BookingError(400, "Enter a valid 10-digit Indian mobile number (or leave it empty).");
  // Accepts "@handle", "handle" or a pasted profile URL.
  const instagram = clean(input.instagram, 100).replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?]/)[0];
  if (instagram && !/^[\w.]{1,30}$/.test(instagram)) throw new BookingError(400, "Enter a valid Instagram username (or leave it empty).");
  if (!isServiceSlug(input.service)) throw new BookingError(400, "Choose a service.");
  const kind = PROSPECT_KINDS.find((k) => k === input.kind) ?? "new";
  const lang = PROSPECT_LANGS.find((l) => l === input.lang) ?? "hinglish";
  const observation = clean(input.observation, 200);
  if (kind === "new" && observation.length < 10) throw new BookingError(400, "Write one true thing you saw about this business (at least 10 characters).");
  const area = clean(input.area, 60);

  const all = await listProspects();
  if (all.length >= MAX_PROSPECTS) throw new BookingError(409, "The list is full. Delete old entries first.");
  const same = all.find((p) => (phone && p.phone === phone) || (instagram && p.instagram.toLowerCase() === instagram.toLowerCase()) ||
    (p.name.toLowerCase() === name.toLowerCase() && p.area.toLowerCase() === area.toLowerCase()));
  if (same) throw new BookingError(409, `${same.name} is already in the list.`);

  const ts = new Date(now).toISOString();
  const p: Prospect = { id: crypto.randomUUID(), createdAt: ts, updatedAt: ts, name, phone, instagram, area, service: input.service, kind, lang, observation, status: "to_contact", sends: [], nextAt: "" };
  await put(p);
  return p;
}

/** Records what the owner did. `to_lead` turns a replied prospect into a lead on the Leads tab. */
export async function actOnProspect(store: BookingStore | null, id: unknown, action: unknown, now = Date.now()): Promise<Prospect> {
  if (!PROSPECT_ACTIONS.includes(action as ProspectAction)) throw new BookingError(400, "Unknown action.");
  const p = await get(id);
  const today = istToday(now);
  if (p.status === "stop" && action !== "stop") throw new BookingError(409, "They asked not to be messaged.");

  if (action === "sent") {
    if (p.kind === "new" && hasPlaceholder(p.observation)) throw new BookingError(409, "Pehle Edit karke ek sachchi baat likho. Abhi placeholder hai.");
    if (p.status !== "to_contact" && p.status !== "contacted") throw new BookingError(409, "Follow-ups stop once they reply or close.");
    if (p.sends.length >= MAX_SENDS) throw new BookingError(409, "Three messages are enough. Leave them now.");
    if (p.sends.includes(today)) throw new BookingError(409, "Already messaged today.");
    p.sends.push(today);
    p.status = "contacted";
    // Day 0 → follow up on day 3 → last one on day 7.
    const wait = p.sends.length === 1 ? 3 : p.sends.length === 2 ? 4 : 0;
    p.nextAt = wait ? istToday(now + wait * 86_400_000) : "";
  } else if (action === "to_lead") {
    if (!store) throw new BookingError(503, "Booking database is not configured.");
    if (p.leadId) throw new BookingError(409, "Already added to Leads.");
    if (!p.phone) throw new BookingError(400, "A lead needs a mobile number. Delete this entry and add it again with the number.");
    const lead = await createManualLead(store, {
      name: p.name, phone: p.phone, service: p.service, company: p.area,
      source: p.kind === "past" ? "past-client" : "outreach", description: p.observation,
    }, now);
    p.leadId = lead.id;
    p.status = "replied";
    p.nextAt = "";
  } else {
    p.status = action as "replied" | "won" | "lost" | "stop";
    p.nextAt = "";
  }
  p.updatedAt = new Date(now).toISOString();
  await put(p);
  return p;
}

export async function deleteProspect(id: unknown): Promise<void> {
  const p = await get(id);
  // Keep "do not message" entries so the same person is not added and messaged again.
  if (p.status === "stop") throw new BookingError(409, "Kept on purpose, so they are not messaged again.");
  await kv().exec([["HDEL", KEY, p.id]]);
}

/** Edits only the fields that are sent. Same checks as adding. */
export async function editProspect(id: unknown, input: Record<string, unknown>, now = Date.now()): Promise<Prospect> {
  const p = await get(id);
  if (p.status === "stop") throw new BookingError(409, "They asked not to be messaged.");
  if ("phone" in input) {
    const raw = clean(input.phone, 20), phone = normalizePhone(raw);
    if (raw && !phone) throw new BookingError(400, "Enter a valid 10-digit Indian mobile number (or leave it empty).");
    p.phone = phone;
  }
  if ("instagram" in input) {
    const ig = clean(input.instagram, 100).replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, "").replace(/^@/, "").split(/[/?]/)[0];
    if (ig && !/^[\w.]{1,30}$/.test(ig)) throw new BookingError(400, "Enter a valid Instagram username (or leave it empty).");
    p.instagram = ig;
  }
  if ("service" in input) { if (!isServiceSlug(input.service)) throw new BookingError(400, "Choose a service."); p.service = input.service; }
  if ("lang" in input) p.lang = PROSPECT_LANGS.find((l) => l === input.lang) ?? p.lang;
  if ("area" in input) p.area = clean(input.area, 60);
  if ("notes" in input) p.notes = clean(input.notes, 500);
  if ("observation" in input) {
    const o = clean(input.observation, 200);
    if (p.kind === "new" && o.length < 10) throw new BookingError(400, "Write one true thing you saw (at least 10 characters).");
    p.observation = o;
  }
  p.updatedAt = new Date(now).toISOString();
  await put(p);
  return p;
}

/** Bulk add. One line each: name | phone | area | service | one true observation. Bad or duplicate lines are reported, not fatal. */
export async function importProspects(text: unknown, now = Date.now()): Promise<{ added: number; skipped: string[] }> {
  const lines = String(text ?? "").slice(0, 12_000).split(/\r?\n|\r/).map((l) => l.trim()).filter(Boolean);
  if (lines.length > 30) throw new BookingError(400, "Ek baar mein 30 se zyada lines nahi.");
  if (!lines.length) throw new BookingError(400, "Kuch paste karo.");
  let added = 0;
  const skipped: string[] = [];
  for (const line of lines) {
    const [name = "", phone = "", area = "", service = "", ...obs] = line.split("|").map((x) => x.trim());
    const slug = service.toLowerCase().replace(/\s+/g, "-");
    try {
      await addProspect({ name, phone, area, service: isServiceSlug(slug) ? slug : "website-development", observation: obs.join(" | ") }, now);
      added++;
    } catch (e) {
      skipped.push(`${name || line.slice(0, 30)}: ${e instanceof BookingError ? e.message : "error"}`);
    }
  }
  return { added, skipped };
}
