import type { Deps, KeyValue, SendResult } from "../../src/lib/intel/core.js";

export const mem = (): KeyValue & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k) };
};
export const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

/** Deterministic browser: manual clock + timers, scripted network, shared storage across tracker instances ("reloads"). */
export class FakeEnv {
  t = Date.UTC(2026, 11, 10, 6, 0, 0);
  local = mem();
  session = mem();
  sent: { body: any; beacon: boolean }[] = [];
  respond: (body: any, beacon: boolean) => SendResult | Promise<SendResult> = () => ({ ok: true, status: 200 });
  visible = true;
  eligible = true;
  pathNow = "/";
  private timers = new Map<number, { at: number; fn: () => void; every?: number }>();
  private nextTimer = 1;
  private rnd = 0;

  deps(): Deps {
    return {
      local: this.local, session: this.session,
      send: async (body, o) => { this.sent.push({ body: JSON.parse(JSON.stringify(body)), beacon: !!o?.beacon }); return this.respond(body, !!o?.beacon); },
      now: () => this.t,
      randomHex: (bytes) => (++this.rnd).toString(16).padStart(bytes * 2, "0"),
      setTimeout: (fn, ms) => { const id = this.nextTimer++; this.timers.set(id, { at: this.t + ms, fn }); return id; },
      clearTimeout: (h) => void this.timers.delete(h as number),
      setInterval: (fn, ms) => { const id = this.nextTimer++; this.timers.set(id, { at: this.t + ms, fn, every: ms }); return id; },
      clearInterval: (h) => void this.timers.delete(h as number),
      eligible: () => this.eligible,
      isVisible: () => this.visible,
      path: () => this.pathNow,
      ctx: () => ({ lang: "en-IN", tz: "Asia/Kolkata", scr: "1080x2400", ref: "l.instagram.com", utm: { source: "instagram" }, tp: 5 }),
    };
  }
  /** Advance time, running due timers in order and letting promises settle between them. */
  async advance(ms: number) {
    const end = this.t + ms;
    for (;;) {
      const due = [...this.timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      const [id, tm] = due;
      this.t = tm.at;
      if (tm.every) tm.at += tm.every; else this.timers.delete(id);
      tm.fn();
      await settle();
    }
    this.t = end;
    await settle();
  }
  pendingTimers() { return this.timers.size; }
  collects() { return this.sent.filter((s) => s.body.op === "collect"); }
  ops(op: string) { return this.sent.filter((s) => s.body.op === op); }
  eventsSent() { return this.collects().flatMap((c) => c.body.events as any[]); }
}
