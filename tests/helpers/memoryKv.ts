import type { Cmd, Kv } from "../../api/_lib/intelKv.js";

/** In-memory emulation of the Redis commands the visitor-intelligence store uses, with TTL and an injectable clock. */
type Entry = { v: any; exp?: number };
export class MemoryKv implements Kv {
  data = new Map<string, Entry>();
  clock = () => Date.now();
  log: Cmd[] = [];

  private get(k: string): Entry | undefined {
    const e = this.data.get(k);
    if (e && e.exp !== undefined && e.exp <= this.clock()) { this.data.delete(k); return undefined; }
    return e;
  }
  private ensure(k: string, init: () => any): any {
    let e = this.get(k);
    if (!e) { e = { v: init() }; this.data.set(k, e); }
    return e.v;
  }
  private drop(k: string, v: any) {
    if ((v instanceof Map || v instanceof Set) ? v.size === 0 : Array.isArray(v) && v.length === 0) this.data.delete(k);
  }
  keys(): string[] { return [...this.data.keys()].filter((k) => this.get(k)); }
  ttl(k: string): number | null { const e = this.get(k); return e?.exp === undefined ? null : Math.ceil((e.exp - this.clock()) / 1000); }

  private bound(b: string | number, isMin: boolean): { v: number; ex: boolean } {
    const s = String(b);
    if (s === "-inf") return { v: -Infinity, ex: false };
    if (s === "+inf" || s === "inf") return { v: Infinity, ex: false };
    return s.startsWith("(") ? { v: Number(s.slice(1)), ex: true } : { v: Number(s), ex: false };
  }
  private inRange(score: number, min: string | number, max: string | number) {
    const lo = this.bound(min, true), hi = this.bound(max, false);
    return (lo.ex ? score > lo.v : score >= lo.v) && (hi.ex ? score < hi.v : score <= hi.v);
  }
  private sorted(m: Map<string, number>) { return [...m.entries()].sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)); }

  async exec(cmds: Cmd[]): Promise<unknown[]> {
    return cmds.map((c) => { this.log.push(c); return this.run(c); });
  }

  private run([name, ...a]: Cmd): unknown {
    const cmd = String(name).toUpperCase();
    const k = String(a[0]);
    switch (cmd) {
      case "SET": { const nx = a.includes("NX"); if (nx && this.get(k)) return null; const exI = a.indexOf("EX"); this.data.set(k, { v: String(a[1]), exp: exI > 0 ? this.clock() + Number(a[exI + 1]) * 1000 : undefined }); return "OK"; }
      case "GET": return this.get(k)?.v ?? null;
      case "DEL": { let n = 0; for (const key of a) if (this.get(String(key))) { this.data.delete(String(key)); n++; } return n; }
      case "EXISTS": return this.get(k) ? 1 : 0;
      case "EXPIRE": { const e = this.get(k); if (!e) return 0; e.exp = this.clock() + Number(a[1]) * 1000; return 1; }
      case "INCR": case "INCRBY": { const e = this.get(k); const n = (e ? Number(e.v) : 0) + (cmd === "INCR" ? 1 : Number(a[1])); if (e) e.v = String(n); else this.data.set(k, { v: String(n) }); return n; }
      case "HSET": { const h: Map<string, string> = this.ensure(k, () => new Map()); let n = 0; for (let i = 1; i < a.length; i += 2) { if (!h.has(String(a[i]))) n++; h.set(String(a[i]), String(a[i + 1])); } return n; }
      case "HGET": return (this.get(k)?.v as Map<string, string> | undefined)?.get(String(a[1])) ?? null;
      case "HMGET": { const h = this.get(k)?.v as Map<string, string> | undefined; return a.slice(1).map((f) => h?.get(String(f)) ?? null); }
      case "HGETALL": { const h = this.get(k)?.v as Map<string, string> | undefined; return h ? [...h.entries()].flat() : []; }
      case "HDEL": { const e = this.get(k); const h = e?.v as Map<string, string> | undefined; let n = 0; for (const f of a.slice(1)) if (h?.delete(String(f))) n++; if (h) this.drop(k, h); return n; }
      case "HINCRBY": { const h: Map<string, string> = this.ensure(k, () => new Map()); const n = Number(h.get(String(a[1])) ?? 0) + Number(a[2]); h.set(String(a[1]), String(n)); return n; }
      case "LPUSH": { const l: string[] = this.ensure(k, () => []); for (const v of a.slice(1)) l.unshift(String(v)); return l.length; }
      case "LTRIM": { const e = this.get(k); if (!e) return "OK"; e.v = (e.v as string[]).slice(Number(a[1]), Number(a[2]) + 1); this.drop(k, e.v); return "OK"; }
      case "LRANGE": { const l = (this.get(k)?.v as string[]) ?? []; const end = Number(a[2]); return l.slice(Number(a[1]), end === -1 ? undefined : end + 1); }
      case "LINDEX": return ((this.get(k)?.v as string[]) ?? [])[Number(a[1])] ?? null;
      case "SADD": { const s: Set<string> = this.ensure(k, () => new Set()); let n = 0; for (const v of a.slice(1)) if (!s.has(String(v))) { s.add(String(v)); n++; } return n; }
      case "SREM": { const s = this.get(k)?.v as Set<string> | undefined; let n = 0; for (const v of a.slice(1)) if (s?.delete(String(v))) n++; if (s) this.drop(k, s); return n; }
      case "SMEMBERS": return [...((this.get(k)?.v as Set<string>) ?? [])];
      case "ZADD": { const z: Map<string, number> = this.ensure(k, () => new Map()); let n = 0; for (let i = 1; i < a.length; i += 2) { if (!z.has(String(a[i + 1]))) n++; z.set(String(a[i + 1]), Number(a[i])); } return n; }
      case "ZREM": { const z = this.get(k)?.v as Map<string, number> | undefined; let n = 0; for (const m of a.slice(1)) if (z?.delete(String(m))) n++; if (z) this.drop(k, z); return n; }
      case "ZCARD": return ((this.get(k)?.v as Map<string, number>)?.size) ?? 0;
      case "ZCOUNT": return this.sorted((this.get(k)?.v as Map<string, number>) ?? new Map()).filter(([, s]) => this.inRange(s, a[1], a[2])).length;
      case "ZRANGE": case "ZREVRANGE": { let arr = this.sorted((this.get(k)?.v as Map<string, number>) ?? new Map()).map(([m]) => m); if (cmd === "ZREVRANGE") arr.reverse(); const end = Number(a[2]); return arr.slice(Number(a[1]), end === -1 ? undefined : end + 1); }
      case "ZRANGEBYSCORE": case "ZREVRANGEBYSCORE": {
        const rev = cmd === "ZREVRANGEBYSCORE";
        let arr = this.sorted((this.get(k)?.v as Map<string, number>) ?? new Map());
        if (rev) arr.reverse();
        arr = arr.filter(([, s]) => (rev ? this.inRange(s, a[2], a[1]) : this.inRange(s, a[1], a[2])));
        const li = a.findIndex((x) => String(x).toUpperCase() === "LIMIT");
        if (li > 0) arr = arr.slice(Number(a[li + 1]), Number(a[li + 1]) + Number(a[li + 2]));
        return arr.map(([m]) => m);
      }
      case "ZREMRANGEBYSCORE": { const z = this.get(k)?.v as Map<string, number> | undefined; let n = 0; if (z) for (const [m, s] of [...z]) if (this.inRange(s, a[1], a[2])) { z.delete(m); n++; } if (z) this.drop(k, z); return n; }
      case "ZREMRANGEBYRANK": { const z = this.get(k)?.v as Map<string, number> | undefined; if (!z) return 0; const arr = this.sorted(z); const len = arr.length; const norm = (i: number) => (i < 0 ? len + i : i); const lo = norm(Number(a[1])), hi = norm(Number(a[2])); let n = 0; arr.forEach(([m], i) => { if (i >= lo && i <= hi) { z.delete(m); n++; } }); this.drop(k, z); return n; }
      case "PFADD": { const s: Set<string> = this.ensure(k, () => new Set()); let ch = 0; for (const v of a.slice(1)) if (!s.has(String(v))) { s.add(String(v)); ch = 1; } return ch; }
      case "PFCOUNT": { const u = new Set<string>(); for (const key of a) for (const m of ((this.get(String(key))?.v as Set<string>) ?? [])) u.add(m); return u.size; }
      default: throw new Error(`MemoryKv: unsupported command ${cmd}`);
    }
  }
}
