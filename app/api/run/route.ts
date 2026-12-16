// Runs one Monid search for the page. The key comes from the visitor (header)
// or, on your own deployment, from MONID_API_KEY plus a matching ACCESS_CODE.
// Nothing is stored or logged except one status line per search (never the key).
//
// POST { provider, endpoint, body }  starts a search
// POST { runId }                     checks on a search that is still running
import { createHash, timingSafeEqual } from 'node:crypto';
import { ENDPOINTS } from '@/lib/searches.ts';
import { PREP_HOSTS } from '@/lib/prep.ts';
import { serverKeyEnabled } from '@/lib/serverKey.ts';
import { Attempts, clientIp } from '@/lib/attempts.ts';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const API = 'https://api.monid.ai/v1';
const ALLOWED = new Set(Object.values(ENDPOINTS).map((e) => `${e.provider} ${e.endpoint}`));
const DONE = new Set(['COMPLETED', 'FAILED', 'BLOCKED', 'STOPPED', 'TIMED_OUT']);
const RUN_ID = /^[A-Za-z0-9_-]{10,64}$/;

const attempts = new Attempts();

const hostOk = (u: unknown) => {
  try { const h = new URL(String(u)).hostname.replace(/^www\./, ''); return PREP_HOSTS.some((d) => h === d || h.endsWith(`.${d}`)); }
  catch { return false; }
};

/** Interview prep may only search and read the sites it lists, not the whole web. */
function prepAllowed(endpoint: string, body: any, query: any): boolean {
  if (endpoint === ENDPOINTS.webSearch.endpoint) {
    const d = String(query?.include_domains ?? '');
    return !!d && d.split(',').every((x) => PREP_HOSTS.includes(x.trim()));
  }
  if (endpoint === ENDPOINTS.webFetch.endpoint)
    return Array.isArray(body?.urls) && body.urls.length > 0 && body.urls.length <= 10 && body.urls.every(hostOk);
  return true;
}

const flat = (q: unknown) => !!q && typeof q === 'object' && !Array.isArray(q)
  && Object.values(q as object).every((v) => ['string', 'number', 'boolean'].includes(typeof v));
const digest = (s: string) => createHash('sha256').update(s).digest();

/** The visitor's own key, or this deployment's key if they gave the right access code. */
async function pickKey(req: Request): Promise<{ key: string; error?: string; status?: number }> {
  const own = req.headers.get('x-monid-key')?.trim();
  if (own) return { key: own };
  const given = req.headers.get('x-access-code');
  if (given && serverKeyEnabled()) {
    // Too many wrong codes, from this visitor or from everyone: stop checking for a while.
    const ip = clientIp(req);
    const wait = attempts.blocked(ip);
    if (wait) return { key: '', status: 429, error: `Too many wrong access codes. Try again in ${wait} minute${wait === 1 ? '' : 's'}.` };
    // Same-time comparison, and a pause on a wrong code, so guessing is slow.
    const hash = digest(given);
    if (timingSafeEqual(hash, digest(process.env.ACCESS_CODE!))) {
      attempts.succeed(ip);
      return { key: process.env.MONID_API_KEY! };
    }
    attempts.fail(ip, hash.toString('hex'));
    await new Promise((r) => setTimeout(r, 1500));
    return { key: '', error: 'Wrong access code.' };
  }
  return { key: '', error: 'Add your Monid API key first.' };
}

/** Monid reports cost in a unit; turn it into dollars. */
function dollars(run: any): number {
  const rc = run?.billing?.reportedCost;
  if (rc && typeof rc.value === 'number') {
    const div = rc.unit === 'MICRO_DOLLAR' ? 1e6 : rc.unit === 'CENT' ? 100 : 1;
    return rc.value / div;
  }
  return typeof run?.cost?.value === 'number' ? run.cost.value : 0;
}

function finish(run: any) {
  const status: string = run.status ?? 'UNKNOWN';
  if (!DONE.has(status)) return Response.json({ pending: true, runId: run.runId, status });
  const http = run.providerResponse?.httpStatus;
  const ok = status === 'COMPLETED' && (!http || http < 400);
  console.log(`[run] ${run.provider} ${run.endpoint} ${status} http=${http ?? '-'} cost=$${dollars(run).toFixed(5)}`);
  return Response.json({
    ok,
    status,
    output: ok ? run.output : null,
    cost: dollars(run),
    error: ok ? undefined : run.reason || run.providerResponse?.error?.message || `Search ${status.toLowerCase().replace('_', ' ')}`,
  });
}

async function poll(runId: string, headers: Record<string, string>, ms: number) {
  const end = Date.now() + ms;
  let run: any = { runId, status: 'RUNNING' };
  while (Date.now() < end) {
    const g = await fetch(`${API}/runs/${encodeURIComponent(runId)}`, { headers });
    if (!g.ok) {
      const e: any = await g.json().catch(() => ({}));
      return { runId, status: 'FAILED', reason: g.status === 401 ? 'Monid rejected the API key.' : e.message || `Monid returned ${g.status}.` };
    }
    run = await g.json();
    if (DONE.has(run.status)) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return run;
}

export async function POST(req: Request) {
  const { key, error, status } = await pickKey(req);
  if (!key) return Response.json({ error }, { status: status ?? 401 });
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

  let p: { provider?: string; endpoint?: string; body?: Record<string, unknown>; query?: Record<string, unknown>; runId?: string };
  try { p = await req.json(); } catch { return Response.json({ error: 'Bad request.' }, { status: 400 }); }

  if (p.runId) {
    if (!RUN_ID.test(p.runId)) return Response.json({ error: 'Bad run id.' }, { status: 400 });
    return finish(await poll(p.runId, headers, 20_000));
  }

  if (!p.provider || !p.endpoint || !ALLOWED.has(`${p.provider} ${p.endpoint}`))
    return Response.json({ error: 'This app only runs its own searches.' }, { status: 400 });
  if ((p.query !== undefined && !flat(p.query)) || !prepAllowed(p.endpoint, p.body, p.query))
    return Response.json({ error: 'This app only runs its own searches.' }, { status: 400 });

  const res = await fetch(`${API}/run`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ provider: p.provider, endpoint: p.endpoint, input: { body: p.body ?? {}, ...(p.query ? { queryParams: p.query } : {}) }, maxCost: 0.02, tag: 'job-tracker' }),
  });
  const run: any = await res.json().catch(() => ({}));

  if (res.status === 202 && run.runId) return finish(await poll(run.runId, headers, 25_000));
  if (!res.ok && res.status !== 408 && res.status !== 502) {
    const msg = res.status === 401 ? 'Monid rejected the API key.'
      : res.status === 402 ? 'Your Monid wallet is empty. Top it up at app.monid.ai.'
      : run?.message || `Monid returned ${res.status}.`;
    return Response.json({ error: msg }, { status: res.status === 401 || res.status === 402 ? res.status : 502 });
  }
  return finish(run);
}
