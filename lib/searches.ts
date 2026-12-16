// Which searches to run. Each one is a single Monid call.
// X and Reddit find drive announcements; LinkedIn and Naukri find job listings.

export type Level = 'Freshers' | 'Juniors';
export type Source = 'X' | 'Reddit' | 'LinkedIn' | 'Naukri';

export interface Search {
  id: string;
  source: Source;
  provider: string;
  endpoint: string;
  body: Record<string, unknown>;
  label: string;
  /** Rough price in USD, shown before a run. */
  estCost: number;
}

export interface Settings {
  role: string;
  location: string;
  levels: Level[];
}

/** The only Monid endpoints the app calls. The server refuses anything else. */
export const ENDPOINTS = {
  x: { provider: 'sft', endpoint: '/free/x/search', price: 0 },
  reddit: { provider: 'sft', endpoint: '/free/reddit/search', price: 0 },
  linkedin: { provider: 'crawl4ai', endpoint: '/linkedin/jobs', price: 0.00013 },
  naukri: { provider: 'everyinfra', endpoint: '/naukri/search', price: 0.001389 },
  // Interview prep: web search on a few sites, then read the best pages in full. Free.
  webSearch: { provider: 'tinyfish', endpoint: '/free/search', price: 0 },
  webFetch: { provider: 'tinyfish', endpoint: '/free/fetch', price: 0 },
} as const;

const day = (d: Date) => d.toISOString().slice(0, 10);

export function buildSearches(s: Settings, today = new Date()): Search[] {
  const role = s.role.trim() || 'software engineer';
  const city = s.location.trim();
  const year = today.getFullYear();
  const since = day(new Date(today.getTime() - 14 * 864e5));
  const out: Search[] = [];
  const add = (source: Source, key: keyof typeof ENDPOINTS, label: string, body: Record<string, unknown>) => {
    const e = ENDPOINTS[key];
    out.push({ id: `${key}-${out.length}`, source, provider: e.provider, endpoint: e.endpoint, body, label, estCost: e.price });
  };

  // Drives: X and Reddit, free.
  for (const q of [`off campus drive ${year} batch`, `hiring freshers ${role}`, `off campus hiring freshers apply`])
    add('X', 'x', q, { query: `${q} after:${since}`, limit: 10 });
  for (const q of [`off campus drive ${year}`, 'off campus hiring freshers', `freshers hiring ${year} batch`])
    add('Reddit', 'reddit', q, { query: q, limit: 10, postedWithin: 'this-month' });

  // Jobs: search for the role itself; the level is worked out afterwards from each job's
  // experience range (Naukri) or its description (LinkedIn). Adding words like "fresher"
  // to the search only makes the sites return looser matches.
  const loc = city || 'India';
  const kw = city ? `${role} ${city}` : role;
  for (const start of [0, 25])
    add('LinkedIn', 'linkedin', `${role}${start ? ' (page 2)' : ''}`, { query: role, location: loc, limit: 25, start, posted: 'month', with_description: true, timeout: 120 });
  add('Naukri', 'naukri', kw, { keyword: kw, limit: 50 });
  return out;
}

export const estimate = (list: Search[]) => list.reduce((a, s) => a + s.estCost, 0);
