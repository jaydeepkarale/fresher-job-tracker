// Counts wrong access codes, per visitor and overall, so a code can't be guessed
// by sending many requests at once. Only different codes count: the page sends
// 9 searches with the same code, so one typo is one wrong guess, not 9.
// Counts live in this server's memory, so a deployment with many instances keeps
// one count per instance. The README shows how to add a Vercel Firewall limit too.

export const WINDOW_MS = 15 * 60_000;
export const PER_IP = 5; // different wrong codes per visitor per window
export const OVERALL = 30; // different wrong codes from everyone per window
const MAX_TRACKED = 10_000;

type Count = { codes: Set<string>; until: number };

export class Attempts {
  private ips = new Map<string, Count>();
  private all: Count = { codes: new Set(), until: 0 };

  /** Minutes left in a lockout for this visitor, or 0 if they may try. */
  blocked(ip: string, now = Date.now()): number {
    const left = (c: Count | undefined, max: number) => (c && c.until > now && c.codes.size >= max ? c.until - now : 0);
    const ms = Math.max(left(this.ips.get(ip), PER_IP), left(this.all, OVERALL));
    return ms ? Math.ceil(ms / 60_000) : 0;
  }

  /** `code` is a hash of the wrong code, never the code itself. */
  fail(ip: string, code: string, now = Date.now()) {
    const add = (c: Count | undefined): Count => {
      const live = c && c.until > now ? c : { codes: new Set<string>(), until: now + WINDOW_MS };
      live.codes.add(code);
      return live;
    };
    this.all = add(this.all);
    if (this.ips.size >= MAX_TRACKED && !this.ips.has(ip)) {
      for (const [k, c] of this.ips) if (c.until <= now) this.ips.delete(k);
      if (this.ips.size >= MAX_TRACKED) return; // the overall count still applies
    }
    this.ips.set(ip, add(this.ips.get(ip)));
  }

  succeed(ip: string) {
    this.ips.delete(ip);
  }
}

/** Vercel sets x-real-ip; elsewhere fall back to the first x-forwarded-for entry. */
export function clientIp(req: Request): string {
  return (
    req.headers.get('x-real-ip')?.trim() ||
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}
