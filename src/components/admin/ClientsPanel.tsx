import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SiInstagram, SiWhatsapp } from "react-icons/si";
import { Copy, Loader2, MapPin, Phone, Plus, Trash2 } from "lucide-react";
import { istToday } from "../../../shared/booking";
import { SERVICE_PRICES, SERVICE_SLUGS } from "../../../shared/servicePricing";
import {
  CALL_SCRIPT, DAILY_TARGET, MAX_SENDS, funnel, hasPlaceholder, PROSPECT_STATUS_LABELS, draftMessage, isProspectDue, replyOptions, sampleLink, suggestReply,
  type Prospect, type ProspectAction,
} from "../../../shared/prospects";

/** "Clients" tab: who to message today. The owner sends from their own WhatsApp / Instagram and then marks it here. */
async function call<T>(action: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/admin/${action}`, body === undefined ? { credentials: "same-origin" } : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Request failed");
  return data as T;
}

const card = "rounded-3xl border border-white/60 bg-white/70 p-4 shadow-xl backdrop-blur-xl sm:p-5";
const input = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-primary focus:ring-4 focus:ring-primary/15";
const chip = "inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const VIEWS = { today: "Aaj", contacted: "Intezaar", replied: "Jawab aaya", all: "Sab" } as const;
type View = keyof typeof VIEWS;

export default function ClientsPanel() {
  const qc = useQueryClient();
  const [view, setView] = useState<View>("today");
  const [adding, setAdding] = useState(false);
  const data = useQuery({ queryKey: ["admin", "clients"], queryFn: () => call<{ clients: Prospect[] }>("clients"), retry: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin"] });
  const act = useMutation({
    mutationFn: (v: { id: string; action: ProspectAction }) => call("client-action", v),
    onSuccess: (_r, v) => { toast.success(v.action === "to_lead" ? "Leads tab mein add ho gaya" : "Save ho gaya"); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const remove = useMutation({ mutationFn: (id: string) => call("client-delete", { id }), onSuccess: refresh, onError: (e: Error) => toast.error(e.message) });

  const today = istToday();
  const all = data.data?.clients ?? [];
  const due = all.filter((p) => isProspectDue(p, today)).sort((a, b) => b.sends.length - a.sends.length); // follow-ups first
  const rows = view === "today" ? due : view === "all" ? all : all.filter((p) => p.status === view);
  const sentToday = all.filter((p) => p.sends.includes(today)).length;
  const fn = funnel(all, today);

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-black uppercase text-slate-900 sm:text-3xl">Get clients</h1>
          <p className="text-sm text-slate-500">Message aap khud bhejte ho. Yahan se kuch apne aap nahi jata.</p>
        </div>
        <button type="button" onClick={() => setAdding((x) => !x)} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-white"><Plus className="h-4 w-4" />{adding ? "Band karo" : "Naya add karo"}</button>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[["Aaj bheje", `${sentToday} / ${DAILY_TARGET}`], ["Aaj baaki", due.length], ["Is hafte bheje", fn.sentWeek], ["Jawab rate", `${fn.replyRate}%`], ["Jawab aaye", fn.replied], ["Client bane", fn.won]].map(([l, v]) => (
          <div key={l} className={card}><p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{l}</p><p className="mt-1 text-2xl font-extrabold tabular-nums text-slate-900">{v}</p></div>
        ))}
      </div>

      {fn.blocked > 0 && <p role="status" className={`${card} text-sm font-semibold text-amber-800`}>{fn.blocked} entry mein "PEHLE CHECK KARO" baaki hai. Edit karke ek sachchi baat likho, tab hi bhej paoge.</p>}
      {adding && <ImportBox onDone={refresh} />}
      {adding && <AddForm onDone={() => { refresh(); setView("today"); }} />}
      <Finder />

      <div className="flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`rounded-full px-4 py-1.5 text-xs font-bold ${view === v ? "bg-primary text-white" : "bg-white/70 text-slate-600"}`}>{VIEWS[v]}</button>
        ))}
      </div>

      {data.isLoading && <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" aria-label="Loading" /></div>}
      {data.error && <div role="alert" className={`${card} text-sm font-semibold text-slate-700`}>{(data.error as Error).message}</div>}
      {data.data && rows.length === 0 && <div className={`${card} text-center text-sm text-slate-500`}>{all.length === 0 ? "List khali hai. Sabse pehle apne purane clients add karo." : "Yahan abhi kuch nahi hai."}</div>}

      <ul className="space-y-3">
        {rows.map((p) => <Row key={p.id} p={p} today={today} busy={act.isPending} act={(action) => act.mutate({ id: p.id, action })} remove={() => { if (window.confirm(`${p.name} ko list se hataun?`)) remove.mutate(p.id); }} />)}
      </ul>
    </div>
  );
}

function Row({ p, today, busy, act, remove }: { p: Prospect; today: string; busy: boolean; act: (a: ProspectAction) => void; remove: () => void }) {
  const [edited, setEdited] = useState<string | null>(null);
  const msg = edited ?? draftMessage(p);
  const sentToday = p.sends.includes(today);
  const blocked = p.kind === "new" && hasPlaceholder(p.observation);
  const [editing, setEditing] = useState(false);
  const canSend = (p.status === "to_contact" || p.status === "contacted") && p.sends.length < MAX_SENDS;
  const talking = p.status === "replied" || p.status === "won";
  const copy = () => navigator.clipboard.writeText(msg).then(() => toast.success("Message copy ho gaya"), () => toast.error("Copy nahi hua"));

  const replies = p.status === "contacted" || p.status === "replied";
  const [theirs, setTheirs] = useState("");
  const [note, setNote] = useState("");
  const suggest = () => {
    const r = suggestReply(theirs, p);
    if (r.stop) { setEdited("Theek hai, ab message nahi aayega. Dhanyavaad."); setNote("Unhone mana kiya hai. Ye ek jawab bhej kar \"Message band\" dabao."); return; }
    setEdited(r.text); setNote(`"${r.label}" wala jawab chuna hai. Bhejne se pehle padh lo.`);
  };

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words font-extrabold text-slate-900">{p.name}</p>
          <p className="text-xs text-slate-500">{[p.kind === "past" ? "Purana client" : "Naya", p.area, SERVICE_PRICES[p.service].title].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-600">{PROSPECT_STATUS_LABELS[p.status]}{p.nextAt ? ` · follow-up ${p.nextAt}` : ""}</span>
      </div>
      {p.notes && !editing && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">Note: {p.notes}</p>}
      {editing && <EditForm p={p} onDone={() => setEditing(false)} />}
      {(canSend || talking || replies) && (
        <>
          <textarea aria-label={`Message for ${p.name}`} className={`${input} mt-3 min-h-[92px]`} value={msg} onChange={(e) => setEdited(e.target.value)} />
          {replies && (
            <div className="mt-2 flex gap-2">
              <input aria-label={`Message from ${p.name}`} className={input} value={theirs} onChange={(e) => setTheirs(e.target.value)} placeholder="Client ka message yahan paste karo" />
              <button type="button" className={`${chip} shrink-0`} disabled={!theirs.trim()} onClick={suggest}>Jawab banao</button>
            </div>
          )}
          {note && <p role="status" className="mt-1 text-xs font-semibold text-slate-600">{note}</p>}
          {replies && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Unhone kaha:</span>
              {replyOptions(p).map((r) => <button key={r.label} type="button" className={chip} onClick={() => { setEdited(r.text); setNote(""); }}>{r.label}</button>)}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {!msg.includes(sampleLink(p.service)) && <button type="button" className={chip} onClick={() => setEdited(`${msg}\n${sampleLink(p.service)}`)}>+ Kaam ka link</button>}
            {p.phone && !hasPlaceholder(msg) && <a className={chip} href={`https://wa.me/91${p.phone}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><SiWhatsapp className="h-3.5 w-3.5 text-emerald-600" />WhatsApp</a>}
            {p.instagram && <a className={chip} href={`https://ig.me/m/${p.instagram}`} target="_blank" rel="noreferrer" onClick={copy}><SiInstagram className="h-3.5 w-3.5 text-pink-600" />Instagram</a>}
            {p.phone && <a className={chip} href={`tel:+91${p.phone}`}><Phone className="h-3.5 w-3.5" />Call</a>}
            <button type="button" className={chip} onClick={copy}><Copy className="h-3.5 w-3.5" />Copy</button>
          </div>
        </>
      )}
      {replies && (
        <details className="mt-3 text-sm text-slate-700">
          <summary className="cursor-pointer text-xs font-bold text-primary">Call par kya bolna hai</summary>
          <ol className="mt-2 list-decimal space-y-1 pl-5">{CALL_SCRIPT.map((l) => <li key={l}>{l}</li>)}</ol>
        </details>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
        {canSend && <button type="button" disabled={busy || sentToday || blocked} onClick={() => act("sent")} className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{sentToday ? "Aaj bhej diya" : blocked ? "Pehle Edit karo" : "Maine bhej diya"}</button>}
        {p.status === "contacted" && <button type="button" disabled={busy} className={chip} onClick={() => act("replied")}>Jawab aaya</button>}
        {p.status !== "stop" && p.status !== "to_contact" && !p.leadId && p.phone && <button type="button" disabled={busy} className={chip} onClick={() => act("to_lead")}>Leads mein daalo</button>}
        {p.status === "replied" && <button type="button" disabled={busy} className={chip} onClick={() => act("won")}>Client bana</button>}
        {p.status !== "stop" && p.status !== "lost" && p.status !== "won" && <button type="button" disabled={busy} className={chip} onClick={() => act("lost")}>Nahi chahiye</button>}
        {p.status !== "stop" && <button type="button" disabled={busy} className={chip} onClick={() => act("stop")}>Message band</button>}
        {p.status !== "stop" && <button type="button" className={chip} onClick={() => setEditing((x) => !x)}>{editing ? "Band karo" : "Edit"}</button>}
        {p.status !== "stop" && <button type="button" aria-label={`Delete ${p.name}`} className="ml-auto p-2 text-slate-400 hover:text-red-600" onClick={remove}><Trash2 className="h-4 w-4" /></button>}
      </div>
    </li>
  );
}

const EMPTY = { name: "", phone: "", instagram: "", area: "", service: SERVICE_SLUGS[0] as string, kind: "new", lang: "hinglish", observation: "" };

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-1"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</span>{children}</label>;
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [v, setV] = useState(EMPTY);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const add = useMutation({
    mutationFn: () => call("client-add", v),
    onSuccess: () => { toast.success("Add ho gaya"); setV((x) => ({ ...EMPTY, kind: x.kind, area: x.area, service: x.service, lang: x.lang })); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const past = v.kind === "past";
  return (
    <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className={`${card} grid gap-3 sm:grid-cols-2`}>
      <Field label="Kaun"><select className={input} value={v.kind} onChange={set("kind")}><option value="new">Naya business</option><option value="past">Purana client</option></select></Field>
      <Field label="Naam *"><input className={input} value={v.name} onChange={set("name")} maxLength={80} required /></Field>
      <Field label="WhatsApp number"><input className={input} value={v.phone} onChange={set("phone")} inputMode="tel" /></Field>
      <Field label="Instagram"><input className={input} value={v.instagram} onChange={set("instagram")} placeholder="@username" /></Field>
      <Field label="Area"><input className={input} value={v.area} onChange={set("area")} placeholder="Ganeshguri" maxLength={60} /></Field>
      <Field label="Service"><select className={input} value={v.service} onChange={set("service")}>{SERVICE_SLUGS.map((s) => <option key={s} value={s}>{SERVICE_PRICES[s].title}</option>)}</select></Field>
      <Field label="Message ki bhasha"><select className={input} value={v.lang} onChange={set("lang")}><option value="hinglish">Hinglish</option><option value="hindi">Hindi</option><option value="english">English</option></select></Field>
      <div className="sm:col-span-2"><Field label={past ? "Unke liye kya kaam kiya tha" : "Unke baare mein ek sachchi baat *"}><input className={input} value={v.observation} onChange={set("observation")} maxLength={200} required={!past} placeholder={past ? "website" : "Aapke Instagram bio mein order ka koi link nahi hai"} /></Field></div>
      <button disabled={add.isPending} className="flex items-center justify-center gap-2 rounded-full bg-primary py-3 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">{add.isPending && <Loader2 className="h-4 w-4 animate-spin" />}List mein add karo</button>
    </form>
  );
}

/** Opens a Google Maps search so the owner can pick businesses by hand (nothing is scraped). */
function Finder() {
  const [q, setQ] = useState("salon");
  const [area, setArea] = useState("Guwahati");
  return (
    <div className={`${card} flex flex-wrap items-end gap-2`}>
      <div className="min-w-[120px] flex-1"><Field label="Business type"><input className={input} value={q} onChange={(e) => setQ(e.target.value)} /></Field></div>
      <div className="min-w-[120px] flex-1"><Field label="Area"><input className={input} value={area} onChange={(e) => setArea(e.target.value)} /></Field></div>
      <a className={chip} href={`https://www.google.com/maps/search/${encodeURIComponent(`${q} in ${area}`)}`} target="_blank" rel="noreferrer"><MapPin className="h-3.5 w-3.5" />Maps par dhoondho</a>
    </div>
  );
}

function EditForm({ p, onDone }: { p: Prospect; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ phone: p.phone, instagram: p.instagram, area: p.area, service: p.service as string, observation: p.observation, notes: p.notes ?? "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: () => call("client-edit", { id: p.id, ...v }),
    onSuccess: () => { toast.success("Save ho gaya"); qc.invalidateQueries({ queryKey: ["admin"] }); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="mt-3 grid gap-3 rounded-2xl bg-slate-50 p-3 sm:grid-cols-2">
      <Field label="WhatsApp number"><input className={input} value={v.phone} onChange={set("phone")} inputMode="tel" /></Field>
      <Field label="Instagram"><input className={input} value={v.instagram} onChange={set("instagram")} placeholder="@username" /></Field>
      <Field label="Area"><input className={input} value={v.area} onChange={set("area")} maxLength={60} /></Field>
      <Field label="Service"><select className={input} value={v.service} onChange={set("service")}>{SERVICE_SLUGS.map((s) => <option key={s} value={s}>{SERVICE_PRICES[s].title}</option>)}</select></Field>
      <div className="sm:col-span-2"><Field label="Ek sachchi baat (message mein jayegi)"><input className={input} value={v.observation} onChange={set("observation")} maxLength={200} /></Field></div>
      <div className="sm:col-span-2"><Field label="Note (sirf aapke liye)"><input className={input} value={v.notes} onChange={set("notes")} maxLength={500} placeholder="Principal Sir kal 4 baje milenge" /></Field></div>
      <button disabled={save.isPending} className="rounded-full bg-primary py-2.5 text-sm font-bold text-white disabled:opacity-50 sm:col-span-2">Save karo</button>
    </form>
  );
}

function ImportBox({ onDone }: { onDone: () => void }) {
  const [text, setText] = useState("");
  const [report, setReport] = useState<string[]>([]);
  const run = useMutation({
    mutationFn: () => call<{ added: number; skipped: string[] }>("client-import", { text }),
    onSuccess: (r) => { setReport([`${r.added} add hue`, ...r.skipped]); if (r.added) { setText(""); onDone(); } },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className={`${card} space-y-2`}>
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Bahut saare ek saath (ek line = ek business)</p>
      <textarea aria-label="Bulk import" className={`${input} min-h-[96px] font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"naam | number | area | service | ek sachchi baat\nGlow Salon | 9876543210 | Jagiroad | website-development | Instagram bio mein booking link nahi hai"} />
      <button type="button" disabled={run.isPending || !text.trim()} onClick={() => run.mutate()} className={chip}>Import karo</button>
      {report.map((r) => <p key={r} className="text-xs text-slate-600">{r}</p>)}
    </div>
  );
}
