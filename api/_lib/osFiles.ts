import crypto from "node:crypto";
import { get as blobGet, put as blobPut, del as blobDel } from "@vercel/blob";
import { FILE_TYPES, MAX_FILE_BYTES, extOf, safeName, sniffOk } from "../../shared/files.js";
import { BookingError } from "./bookingService.js";
import { colDel, colGet, colList, colPut } from "./os.js";

/** Client files (agreements, screenshots, invoices) in a PRIVATE Vercel Blob store; only the admin session can read them. */
export interface FileStorage {
  put(pathname: string, bytes: Buffer, contentType: string): Promise<void>;
  get(pathname: string): Promise<Buffer | null>;
  del(pathname: string): Promise<void>;
}
export const filesConfigured = () => (process.env.BLOB_READ_WRITE_TOKEN?.length ?? 0) > 10 || custom !== null;
let custom: FileStorage | null = null;
export const setFileStorage = (s: FileStorage | null) => { custom = s; };
const blobStorage: FileStorage = {
  async put(p, bytes, type) { await blobPut(p, bytes, { access: "private", contentType: type, addRandomSuffix: false, allowOverwrite: false }); },
  async get(p) { const r = await blobGet(p, { access: "private" }); if (!r || r.statusCode !== 200) return null; return Buffer.from(await new Response(r.stream).arrayBuffer()); },
  async del(p) { await blobDel(p); },
};
const storage = () => { if (!filesConfigured()) throw new BookingError(503, "File storage is not set up yet."); return custom ?? blobStorage; };

export interface FileMeta { id: string; createdAt: string; name: string; size: number; type: string; pathname: string; leadRef: string; projectId: string; note: string }
const MAX_FILES = 500;
const bad = (m: string) => new BookingError(400, m);

export const listFiles = async (f: { leadRef?: string; projectId?: string } = {}): Promise<FileMeta[]> =>
  (await colList<FileMeta>("files")).filter((x) => (!f.leadRef || x.leadRef === f.leadRef.toUpperCase()) && (!f.projectId || x.projectId === f.projectId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export async function uploadFile(input: Record<string, unknown>, now = Date.now()): Promise<FileMeta> {
  const st = storage();
  const name = safeName(typeof input.name === "string" ? input.name : "");
  const ext = extOf(name);
  if (!name || !FILE_TYPES[ext]) throw bad(`Allowed files: ${Object.keys(FILE_TYPES).join(", ")}.`);
  const b64 = typeof input.data === "string" ? input.data : "";
  if (!b64 || b64.length > Math.ceil((MAX_FILE_BYTES * 4) / 3) + 8) throw bad(`File is too large (max ${MAX_FILE_BYTES / 1024 / 1024} MB).`);
  const bytes = Buffer.from(b64, "base64");
  if (!bytes.length || bytes.length > MAX_FILE_BYTES) throw bad(`File is empty or larger than ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  if (!sniffOk(ext, bytes)) throw bad("The file contents don't match its type.");
  if ((await colList("files")).length >= MAX_FILES) throw bad("File limit reached. Delete some files first.");
  const id = crypto.randomUUID();
  const pathname = `files/${id}.${ext}`; // server-chosen: the client never controls the storage path
  await st.put(pathname, bytes, FILE_TYPES[ext]);
  const m: FileMeta = {
    id, createdAt: new Date(now).toISOString(), name, size: bytes.length, type: FILE_TYPES[ext], pathname,
    leadRef: typeof input.leadRef === "string" ? input.leadRef.trim().toUpperCase().slice(0, 20) : "",
    projectId: typeof input.projectId === "string" ? input.projectId.trim().slice(0, 64) : "",
    note: typeof input.note === "string" ? input.note.trim().slice(0, 200) : "",
  };
  await colPut("files", id, m);
  return m;
}
export async function downloadFile(id: unknown): Promise<{ meta: FileMeta; bytes: Buffer }> {
  const meta = typeof id === "string" && id.length <= 64 ? await colGet<FileMeta>("files", id) : null;
  if (!meta) throw new BookingError(404, "File not found.");
  const bytes = await storage().get(meta.pathname);
  if (!bytes) throw new BookingError(404, "File content is missing.");
  return { meta, bytes };
}
export async function deleteFile(id: unknown): Promise<FileMeta> {
  const meta = typeof id === "string" && id.length <= 64 ? await colGet<FileMeta>("files", id) : null;
  if (!meta) throw new BookingError(404, "File not found.");
  await storage().del(meta.pathname).catch(() => undefined);
  await colDel("files", meta.id);
  return meta;
}
