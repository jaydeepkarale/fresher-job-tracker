// Interview prep: recent interview-experience posts from Reddit for the role you searched,
// plus the companies that show up most in your results. All on Monid's free tier.
// The page shows the posts; any AI can then pull the questions out of them.
import { ENDPOINTS } from './searches.ts';
import type { Job } from './sort.ts';

export interface PrepSearch {
  id: string;
  label: string;
  company?: string;
  provider: string;
  endpoint: string;
  body: Record<string, unknown>;
}

export interface PrepPost {
  id: string;
  url: string;
  title: string;
  subreddit: string;
  posted: string;
  likes: number;
  comments: number;
  company?: string;
  excerpt: string;
}

/** Interview posts read per run. Monid's free tier allows 50 calls an hour per key. */
export const MAX_POSTS = 12;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Short company name for a search: "Amazon Development Centre India Pvt Ltd" -> "Amazon". */
export function shortCompany(name: string): string {
  const cut = clean(name)
    .replace(/\(.*?\)/g, ' ')
    .replace(/\b(private|pvt\.?|limited|ltd\.?|llp|inc\.?|corp(oration)?|technologies|technology|solutions|services|software|india|development|centre|center|global|labs?|co\.?)\b/gi, ' ');
  return clean(cut).split(' ').slice(0, 2).join(' ');
}

/** The companies that appear most often in the matched jobs, skipping agencies. */
export function topCompanies(jobs: Job[], n = 3): string[] {
  const count = new Map<string, number>();
  for (const j of jobs) {
    if (j.match === false || j.flags.includes('Agency')) continue;
    const c = shortCompany(j.company);
    if (c.length < 2) continue;
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, n).map(([c]) => c);
}

/** Reddit search needs every word in the post, so the searches stay short. */
export function prepSearches(role: string, companies: string[]): PrepSearch[] {
  const r = clean(role) || 'software engineer';
  const e = ENDPOINTS.reddit;
  const add = (label: string, company?: string): PrepSearch => ({
    id: `prep-${label}`, label, company, provider: e.provider, endpoint: e.endpoint,
    body: { query: label, limit: 10, postedWithin: 'this-year' },
  });
  return [
    add(`${r} interview experience`),
    add(`${r} interview questions`),
    ...companies.map((c) => add(`${c} interview experience`, c)),
  ];
}

export function postRequest(url: string) {
  const e = ENDPOINTS.redditPost;
  return { provider: e.provider, endpoint: e.endpoint, body: { post: url } };
}

interface Found { post: any; company?: string }

/**
 * Keeps the posts that are about an interview, drops repeats and questions like
 * "any tips?" with no body, and puts the most useful first: company posts, then likes.
 */
export function pickPosts(results: { search: PrepSearch; output: unknown }[], max = MAX_POSTS): Found[] {
  const seen = new Map<string, Found>();
  for (const { search, output } of results) {
    const posts = (output as any)?.posts;
    if (!Array.isArray(posts)) continue;
    for (const p of posts) {
      if (!p?.id || !p?.url) continue;
      const had = seen.get(p.id);
      if (had) { had.company ??= search.company; continue; }
      if (!/interview|\boa\b|assessment/i.test(String(p.title ?? ''))) continue;
      if (/resume|cv\b|not getting|no interviews|viable career|getting interview calls/i.test(String(p.title))) continue;
      seen.set(p.id, { post: p, company: search.company });
    }
  }
  const score = (f: Found) => (f.company ? 1000 : 0) + (f.post.likes ?? 0) + 2 * (f.post.comments ?? 0);
  return [...seen.values()].sort((a, b) => score(b) - score(a)).slice(0, max);
}

/** Turns a Reddit post (from search or from /free/reddit/post) into a card. */
export function toPrepPost(p: any, company?: string): PrepPost | null {
  if (!p?.id || !p?.url) return null;
  const text = String(p.text ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\n\s*\n+/g, '\n').trim();
  return {
    id: String(p.id),
    url: String(p.url),
    title: clean(String(p.title ?? '')),
    subreddit: String(p.subreddit ?? ''),
    posted: String(p.postedAt ?? '').slice(0, 10),
    likes: Number(p.likes ?? 0),
    comments: Number(p.comments ?? 0),
    company,
    excerpt: text,
  };
}

/** Post text plus a ready-made prompt, for pasting into Claude, ChatGPT, Gemini or any other AI. */
export function toPrepText(role: string, posts: PrepPost[]): string {
  const head = [
    `I'm preparing for ${clean(role) || 'software engineer'} interviews. Below are ${posts.length} recent interview experiences that candidates posted on Reddit.`,
    '',
    'Please:',
    '1. Pull out every interview question or task mentioned, with the company and round where the post says it.',
    '2. Group them into Technical, Scenario-based and Behavioural, and mark the ones that come up more than once.',
    '3. Ask me for my resume, then write answers based on my real experience for the behavioural and scenario questions.',
    '4. Make me a 7-day study plan that covers the technical topics, most frequent first.',
    '',
    'Only use questions that appear in these posts. Do not invent questions.',
    '',
  ];
  const body = posts.map((p, i) => [
    `--- Post ${i + 1}: ${p.title}`,
    `r/${p.subreddit} · ${p.posted}${p.company ? ` · ${p.company}` : ''} · ${p.url}`,
    p.excerpt || '(No text in the post. Open the link to read the comments.)',
    '',
  ].join('\n'));
  return [...head, ...body].join('\n');
}

export function toPrepCSV(posts: PrepPost[]): string {
  const q = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formulas
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = ['Posted,Company,Title,Subreddit,Likes,Comments,Excerpt,Link'];
  for (const p of posts) lines.push([p.posted, p.company ?? '', p.title, p.subreddit, p.likes, p.comments, p.excerpt, p.url].map(q).join(','));
  return lines.join('\r\n');
}
