/**
 * Minimal Redis access for visitor intelligence.
 *
 * Talks to the SAME Upstash database as bookings / visit log (UPSTASH_REDIS_REST_URL + TOKEN) through the REST
 * `/pipeline` endpoint, so one HTTP round-trip carries many commands. No extra dependency.
 *
 * Unlike api/_lib/visitStore.ts there is deliberately NO in-memory fallback in production: visitor data held in a
 * single serverless instance would be lost, inconsistent and impossible to delete properly. Without Upstash the
 * feature reports "unavailable" and stores nothing. Tests inject an in-memory implementation with setKv().
 */

export type Cmd = (string | number)[];

export interface Kv {
  /** Run commands in order (non-atomic) and return one result per command. Throws if any command errors. */
  exec(cmds: Cmd[]): Promise<unknown[]>;
}

let injected: Kv | null = null;
/** Test hook. Pass null to restore the real store. */
export function setKv(kv: Kv | null): void {
  injected = kv;
}

export const intelStorageConfigured = (): boolean =>
  Boolean(injected || (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN));

const redisKv: Kv = {
  async exec(cmds) {
    if (!cmds.length) return [];
    const res = await fetch(`${process.env.UPSTASH_REDIS_REST_URL}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
    });
    if (!res.ok) throw new Error(`redis ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    return out.map((r) => {
      if (r.error) throw new Error(`redis command failed: ${r.error}`);
      return r.result;
    });
  },
};

export function getKv(): Kv | null {
  if (injected) return injected;
  return intelStorageConfigured() ? redisKv : null;
}
