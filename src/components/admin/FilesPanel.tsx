import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Download, FileText, Loader2, Trash2, Upload } from "lucide-react";
import { FILE_TYPES, MAX_FILE_BYTES } from "../../../shared/files";

async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}
interface FileMeta { id: string; createdAt: string; name: string; size: number; leadRef: string; projectId: string; note: string }
const card = "rounded-3xl border border-white/60 bg-white/75 p-4 shadow-lg backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const kb = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const toBase64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("Could not read the file.")); r.readAsDataURL(f); });

/** Files attached to leads / projects. Stored privately; opened only through the admin session. */
export default function FilesPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["os", "files"], queryFn: () => call<{ files: FileMeta[]; enabled: boolean }>("os-files") });
  const [ref, setRef] = useState(""); const [note, setNote] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const up = useMutation({
    mutationFn: async (f: File) => {
      if (f.size > MAX_FILE_BYTES) throw new Error(`Max ${MAX_FILE_BYTES / 1048576} MB per file.`);
      return call("os-fileop", { op: "upload", name: f.name, data: await toBase64(f), leadRef: ref, note });
    },
    onSuccess: () => { toast.success("File saved"); setNote(""); qc.invalidateQueries({ queryKey: ["os"] }); },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => { if (pick.current) pick.current.value = ""; },
  });
  const del = useMutation({ mutationFn: (id: string) => call("os-fileop", { op: "delete", id }), onSuccess: () => { toast.success("File deleted"); qc.invalidateQueries({ queryKey: ["os"] }); }, onError: (e: Error) => toast.error(e.message) });

  if (q.isLoading) return <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;
  if (q.isError || !q.data) return <div role="alert" className="flex items-center gap-3 rounded-2xl bg-rose-50 p-4 text-sm font-medium text-rose-700"><AlertCircle className="h-5 w-5" /><span className="flex-1">{(q.error as Error)?.message || "Could not load."}</span><button onClick={() => q.refetch()} className="rounded-full bg-white px-4 py-1.5 text-xs font-bold shadow-sm">Retry</button></div>;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <section className={card}>
        <h2 className="mb-3 text-sm font-extrabold text-slate-900">Attach a file</h2>
        {!q.data.enabled && <p className="mb-3 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-800">File storage isn’t connected yet.</p>}
        <div className="space-y-3">
          <input className={input} placeholder="Lead ref (optional, e.g. NP-1A2B3C4D)" aria-label="Lead ref" value={ref} onChange={(e) => setRef(e.target.value)} />
          <input className={input} placeholder="Note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <input ref={pick} type="file" hidden accept={Object.keys(FILE_TYPES).map((e) => `.${e}`).join(",")} onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); }} />
          <button disabled={!q.data.enabled || up.isPending} onClick={() => pick.current?.click()} className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">{up.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Choose file</button>
        </div>
        <p className="mt-3 text-xs text-slate-500">PDF, images, Word/Excel/PowerPoint, TXT, CSV — up to {MAX_FILE_BYTES / 1048576} MB. Stored privately; only you can open them here.</p>
      </section>
      <section className={card}>
        <h2 className="mb-3 text-sm font-extrabold text-slate-900">Files ({q.data.files.length})</h2>
        {q.data.files.length === 0 ? <p className="text-sm text-slate-500">No files yet.</p> : (
          <ul className="divide-y divide-slate-100 text-sm">
            {q.data.files.map((f) => (
              <li key={f.id} className="flex items-center gap-3 py-2.5">
                <FileText className="h-5 w-5 shrink-0 text-primary" />
                <div className="min-w-0 flex-1"><div className="truncate font-semibold text-slate-800">{f.name}</div><div className="text-xs text-slate-500">{kb(f.size)} · {f.createdAt.slice(0, 10)}{f.leadRef ? ` · ${f.leadRef}` : ""}{f.note ? ` · ${f.note}` : ""}</div></div>
                <a aria-label={`Download ${f.name}`} href={`/api/admin/os-file?id=${encodeURIComponent(f.id)}`} className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><Download className="h-4 w-4" /></a>
                <button aria-label={`Delete ${f.name}`} onClick={() => { if (window.confirm(`Delete “${f.name}”?`)) del.mutate(f.id); }} className="rounded-full p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
