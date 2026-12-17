// Interview prep for one role, or one company + role: web searches on Reddit, LinkedIn,
// AmbitionBox, Glassdoor and YouTube from the last 6 months, then the best Reddit,
// LinkedIn and AmbitionBox pages read in full. All on Monid's free tier.
// The tracker collects; the user's own AI turns it into a question bank (three prompts).
import { ENDPOINTS } from './searches.ts';
import type { Level } from './searches.ts';
import type { Job } from './sort.ts';

export type PrepSource = 'Reddit' | 'LinkedIn' | 'AmbitionBox' | 'Glassdoor' | 'YouTube';

/** How each site is used: read in full, shown as a snippet, or listed as a link. */
const SITES: Record<PrepSource, { domains: string; use: 'read' | 'snippet' | 'link'; searches: number }> = {
  Reddit: { domains: 'reddit.com', use: 'read', searches: 3 },
  LinkedIn: { domains: 'linkedin.com', use: 'read', searches: 3 },
  AmbitionBox: { domains: 'ambitionbox.com', use: 'read', searches: 2 },
  Glassdoor: { domains: 'glassdoor.co.in,glassdoor.com', use: 'snippet', searches: 2 }, // a company's interview page is read in full
  YouTube: { domains: 'youtube.com', use: 'link', searches: 2 },
};

/** The only sites interview prep may search or read (the API checks this too). */
export const PREP_HOSTS = ['reddit.com', 'linkedin.com', 'ambitionbox.com', 'glassdoor.co.in', 'glassdoor.com', 'youtube.com'];

/** Pages read in full per run. */
export const MAX_READ = 15;
const PER_SOURCE: Partial<Record<PrepSource, number>> = { Reddit: 7, LinkedIn: 5, AmbitionBox: 4, Glassdoor: 2 };

export interface PrepTarget {
  role: string;
  company?: string;
  experience: string; // "0–1 years"
}

export interface PrepSearch {
  id: string;
  label: string;
  source: PrepSource;
  general?: boolean; // role-wide search run because the company had too little
  provider: string;
  endpoint: string;
  query: Record<string, string>;
}

export interface Candidate {
  url: string;
  title: string;
  snippet: string;
  source: PrepSource;
  general?: boolean;
  score: number;
}

export interface PrepPost {
  id: string;
  url: string;
  title: string;
  source: PrepSource;
  posted: string;
  company?: string;
  /** role: this role at this company · all: the company's page for every role · company: another role there · other: this role at another company */
  group?: 'role' | 'all' | 'company' | 'other';
  general?: boolean;
  seller?: boolean;
  excerpt: string;
}

export interface PrepLink { url: string; title: string; snippet?: string }

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const lower = (s: string) => s.toLowerCase();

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

/** Experience for the prompts: the job's own range if it has one, else the level. */
export function experienceFor(level: Level | Level[], jobExperience?: string): string {
  const own = clean(jobExperience ?? '').replace(/\s*[-–]\s*/g, '–').replace(/\s*\b(yrs?|years?)\b\.?/i, ' years');
  if (/^\d+(–\d+)? years$/.test(own)) return own === '1 years' ? '1 year' : own;
  const ls = Array.isArray(level) ? level : [level];
  if (ls.includes('Freshers') && ls.includes('Juniors')) return '0–3 years';
  return ls.includes('Juniors') ? '1–3 years' : '0–1 years';
}

/** "forward deployed engineer" -> "FDE", the way people write it in posts. Short roles stay. */
export function shortRole(role: string): string {
  const w = clean(role).split(' ').filter(Boolean);
  return w.length >= 3 ? w.map((x) => x[0].toUpperCase()).join('') : clean(role);
}

const sixMonthsAgo = (today: Date) => {
  const d = new Date(today);
  d.setMonth(d.getMonth() - 6);
  return d.toISOString().slice(0, 10);
};

/** 12 searches: 3 Reddit, 3 LinkedIn, 2 AmbitionBox, 2 Glassdoor, 2 YouTube. */
export function prepSearches(t: PrepTarget, today = new Date(), opts: { general?: boolean; only?: PrepSource[] } = {}): PrepSearch[] {
  const r = clean(t.role) || 'software engineer';
  const c = opts.general ? '' : clean(t.company ?? '');
  // A company search names only the company first: few people post about one exact role.
  const labels = c
    ? [`${c} interview experience`, `${c} interview questions`, `${c} ${shortRole(r)} interview`]
    : [`${r} interview experience`, `${r} interview questions`, `${r} interview rounds India`];
  const e = ENDPOINTS.webSearch;
  const out: PrepSearch[] = [];
  for (const [source, site] of Object.entries(SITES) as [PrepSource, (typeof SITES)[PrepSource]][]) {
    if (opts.only && !opts.only.includes(source)) continue;
    for (const label of labels.slice(0, site.searches)) {
      out.push({
        id: `prep-${source}-${out.length}${opts.general ? '-g' : ''}`, label, source, general: opts.general || undefined,
        provider: e.provider, endpoint: e.endpoint,
        query: { query: label, include_domains: site.domains, location: 'IN', after_date: sixMonthsAgo(today), purpose: 'First-hand interview experiences and the questions candidates were asked' },
      });
    }
  }
  return out;
}

/** One URL per page: no tracking bits, YouTube keeps only its video id. */
export function normalUrl(u: string): string {
  try {
    const x = new URL(u);
    const host = x.hostname.replace(/^(www|m|old|app|in)\./, '');
    if (host.endsWith('youtube.com')) return `https://www.youtube.com/watch?v=${x.searchParams.get('v') ?? ''}`;
    return `https://www.${host}${x.pathname.replace(/\/$/, '')}`; // www and app. pages are the same page
  } catch { return u; }
}

const ABOUT_INTERVIEW = /interview|question|\brounds?\b|\boa\b|assessment|screen(ing)?\b|onsite/i;
const FIRST_HAND = /experience|i was asked|asked me|my interview|interviewed|got (an |the )?offer|cracked|\brounds?\b|phone screen|onsite|\bl[1-3]\b|i gave|real interview|mock interview/i;
const LISTY = /\btop \d+|\d+\+? (most|common|essential|must)|playbook|guide\b|cheat ?sheet|bundle|handbook|must[- ]know|questions and answers|q&a|crack(ing)? |in \d+ days|thank me later/i;
const ASKING = /what should i expect|any tips|coming up|need help|how to prepare/i;
const OFF_TOPIC = /\boffer\b|joining|onboard|bench(ing|ers)?\b|\bppo\b|stipend|\bctc\b|\blpa\b|salary|salaries|compensation|package|hike|layoff|notice period|work culture|is .* good (company|to)/i;
/** "Got the offer", "2026 batch?", "when is onboarding": about joining, not about the interview. */
const JOINING = /\boffer\b|onboard|\bloi\b|letter of intent|\bbatch\b|joining|internship|placed|bench(ing|ers)?\b|stipend|package|shortlist(ed|ing)?\b|placement query|\bquery\b/i;
const ABOUT_PROCESS = /interview|hackathon|\brounds?\b|process|assessment|\boa\b|\btest\b|question|asked|selection/i;
const ANNOUNCEMENT = /happy to (join|share|announce)|excited to (join|share|announce)|thrilled to|new beginnings|congratulat|posted on/i;
const NOT_AN_INTERVIEW = /we('re| are) hiring|\bour\b.{0,30}\bhiring\b|hiring (cycle|drive|update)|open roles|openings|how to hire|how to pass|jobs in|\$\d|salary|compensation|\bctc\b/i;
const COURSE_CHANNEL = /mindmajix|edureka|simplilearn|intellipaat|great learning|learnbay|scaler|upgrad|course|bootcamp/i;

const slug = (s: string) => lower(s).replace(/[^a-z0-9]+/g, '');

function readable(c: Candidate, company?: string): boolean {
  const url = c.url;
  if (c.source === 'Reddit') return /\/comments\//.test(url);
  if (c.source === 'LinkedIn') {
    if (!/\/(posts|feed\/update|pulse)\//.test(url)) return false;
    if (company && new RegExp(`/posts/${slug(company)}[_-]`).test(url.toLowerCase())) return false; // the company's own post
    return !(c.general && /\/pulse\//.test(url)); // articles about the role, not interviews
  }
  // Role-wide: a company's page for one role. For one company: its page for every role too.
  if (c.source === 'AmbitionBox') return company && !c.general ? /\/interviews\/[^/]+-interview-questions/.test(url) : /\/interviews\/[^/]+-interview-questions\/[^/]+/.test(url);
  if (c.source === 'Glassdoor') return !!company && !c.general && /\/Interview\//i.test(url);
  return false;
}

const mentions = (text: string, company: string) => {
  const first = lower(company).split(' ').find((w) => w.length > 1);
  return !!first && lower(text).replace(/[-_]/g, ' ').includes(first);
};

function scoreOf(c: { title: string; snippet: string; url: string; source: PrepSource; general?: boolean }, company?: string): number {
  const text = `${c.title} ${c.snippet}`;
  let s = 0;
  if (FIRST_HAND.test(text)) s += 5;
  if (LISTY.test(text)) s -= 4;
  if (ASKING.test(c.title)) s -= 1;
  if (OFF_TOPIC.test(c.title)) s -= 4;
  if (c.source === 'Reddit') s += 2;
  if (company && !c.general) s += mentions(`${text} ${c.url}`, company) ? 6 : -20; // another company
  if (c.general) s -= 3;
  return s;
}

/** Sorts what the searches found into pages to read in full, Glassdoor snippets and YouTube links. */
export function pickPages(results: { search: PrepSearch; output: unknown }[], company?: string) {
  const seen = new Set<string>();
  const read: Candidate[] = [];
  const snippets: Candidate[] = [];
  const videos: Candidate[] = [];
  for (const { search, output } of results) {
    const items = (output as any)?.results;
    if (!Array.isArray(items)) continue;
    for (const it of items) {
      if (!it?.url || !it?.title) continue;
      const url = normalUrl(String(it.url));
      if (seen.has(url)) continue;
      seen.add(url);
      const c: Candidate = { url, title: clean(String(it.title)), snippet: clean(String(it.snippet ?? '')), source: search.source, general: search.general, score: 0 };
      const text = `${c.title} ${c.snippet}`;
      if (!ABOUT_INTERVIEW.test(text) && !(company && !c.general && mentions(text + url, company))) continue;
      // Posts about the role at other companies: only real interview reports.
      if (c.general && (NOT_AN_INTERVIEW.test(text) || !FIRST_HAND.test(text))) continue;
      if ((JOINING.test(c.title) || OFF_TOPIC.test(c.title)) && !ABOUT_PROCESS.test(c.title)) continue;
      if (c.source === 'LinkedIn' && (ANNOUNCEMENT.test(text) || NOT_AN_INTERVIEW.test(c.title))) continue;
      if (company && !c.general) {
        // Reddit and LinkedIn: the company has to be what the post is about, not a passing mention.
        if (c.source === 'Reddit' && !mentions(c.title, company)) continue;
        if (c.source === 'LinkedIn' && !mentions(c.title, company) && !(mentions(c.snippet, company) && /interview/i.test(c.snippet))) continue;
        if (search.source === 'YouTube' && !mentions(c.title, company)) continue;
      }
      c.score = scoreOf(c, company);
      const use = SITES[search.source].use;
      const isSnippet = use === 'snippet' && /\/(Interview|Community)\//.test(String(it.url)) && !/bowl$/i.test(c.title) && c.snippet;
      if (readable(c, company)) read.push(c);
      if (isSnippet) snippets.push(c); // kept too, in case the page can't be read
      else if (use === 'link' && /watch\?v=./.test(url)) {
        if (COURSE_CHANNEL.test(c.title)) c.score -= 4;
        videos.push(c);
      }
    }
  }
  const best = (xs: Candidate[]) => xs.sort((a, b) => b.score - a.score);
  const picked: Candidate[] = [];
  const taken: Partial<Record<PrepSource, number>> = {};
  for (const c of best(read)) {
    if (picked.length >= MAX_READ) break;
    if ((taken[c.source] ?? 0) >= (PER_SOURCE[c.source] ?? MAX_READ)) continue;
    if (c.score < -6) continue; // about another company
    taken[c.source] = (taken[c.source] ?? 0) + 1;
    picked.push(c);
  }
  const short = (x: string) => (x.length > 110 ? `${x.slice(0, 100).replace(/\s+\S*$/, '')}…` : x);
  const tidy = (c: Candidate) => {
    const repeat = c.snippet && lower(c.title).includes(lower(c.snippet.slice(0, 40)));
    return { ...c, title: short(c.title), snippet: repeat && c.title.length > 110 ? c.title : repeat ? '' : c.snippet };
  };
  return {
    read: picked,
    snippets: best(snippets).filter((c) => c.score > -6).slice(0, 6).map(tidy),
    videos: best(videos).filter((c) => c.score > -6).slice(0, 5).map(tidy),
  };
}

/** Pages are read 10 at a time. */
export function fetchRequests(urls: string[]) {
  const e = ENDPOINTS.webFetch;
  const out = [];
  for (let i = 0; i < urls.length; i += 10)
    out.push({ provider: e.provider, endpoint: e.endpoint, body: { urls: urls.slice(i, i + 10), per_url_timeout_ms: 45000 } });
  return out;
}

const BLOCKED = /let.s make sure it.s you|prove your humanity|i'?m not a robot|verify you are (a )?human|security check|sign in to (view|see)|join linkedin to|agree & join linkedin|by clicking continue,? you agree/i;
const SELLER = /interview bundles?|handbooks?\b|enrol+ (now|today)|join (my|our) (course|cohort|bootcamp)|use code|\d+% off|answers to all \d+ questions|full answers for all|mindmajix|bootcamp|our free\b|try our\b|our (ai )?(agent|tool|app|platform) (at|on|here)/i;

/** Strips ads, menus and comment-sorting clutter so the AI gets the interview and the replies. */
export function cleanText(source: PrepSource, raw: string): string {
  let t = raw.replace(/\\([_*[\]()#>.-])/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\r/g, '');
  if (source === 'Reddit') {
    const h = t.search(/^# /m); // subreddit, age and user come before the title; the card shows those
    if (h >= 0) t = t.slice(h).replace(/^# .*\n/, '');
    t = t
      .replace(/\n[^\n]*\n\s*•\s*\n+\s*Ad\s*\n[\s\S]*?\n\s*[a-z0-9-]+(\.[a-z0-9-]+)+\s*(?=\n)/gi, '\n')
      .replace(/AutoModerator[\s\S]*?Read More »/g, '')
      .replace(/^\s*(Open comment sort options|Learn More|Sign Up|Play Now|Shop Now|Install|Comment deleted by user|Best|New \(Default\)|Top|Comment removed by moderator|\[deleted\]|Top 1% Commenter|•|Be the first to comment|Nobody's responded.*)\s*$/gm, '')
      .replace(/^# Comments Section\s*$/m, 'Comments:');
  }
  if (source === 'AmbitionBox') {
    const h = t.indexOf('\n# ');
    if (h > 0) t = t.slice(h + 1);
    t = t
      .replace(/^#+ AMBITIONBOX COMMUNITIES[\s\S]*?Explore more on AmbitionBox communities\s*$/gm, '')
      .replace(/^Jobseekers also viewed[\s\S]*?(?=^\S.* asked\s*$|(?![\s\S]))/gm, '')
      .replace(/^\s*(Add your answer|Filter interviews by|Popular Designations|Rate your company|🤫.*|How was your last interview experience\?|Share interview|View all .*|\d+(\.\d+)?k?)\s*$/gm, '')
      .replace(/\.\.\.read more/g, '…');
  }
  if (source === 'LinkedIn') t = t.replace(/={5,}[\s\S]*?(?=\n\n|$)/, '');
  if (source === 'Glassdoor') {
    const h = t.search(/^### .+ Interview\s*$/m); // the reviews start at the first "### Role Interview"
    if (h > 0) t = t.slice(h).replace(/^#{2,} /gm, '');
    t = t.replace(/^\s*(Answer question|Application|Interview|Anonymous (employee|Interview Candidate)|Helpful.*|Share|Report)\s*$/gm, '').replace(/^## .*FAQs[\s\S]*$/m, '');
  }
  // A question page is mostly questions, so it gets more room.
  return t.split('\n').map((l) => l.trimEnd()).join('\n').replace(/\n\s*\n+/g, '\n').trim().slice(0, source === 'AmbitionBox' ? 8000 : 3500);
}

/** A company's interview page for every role, not one. */
const ALL_ROLES = /ambitionbox\.com\/interviews\/[^/]+-interview-questions(\/(fresher|experienced)-candidates)?$|glassdoor\.[a-z.]+\/Interview\/[^/]+-Interview-Questions-E\d+\.htm$/i;

/** One page read in full, as a card. Null when the site showed a captcha or login wall instead. */
export function toPrepPost(res: any, c: Candidate, company?: string, role = ''): PrepPost | null {
  const raw = String(res?.text ?? '');
  if (raw.length < 300 || (BLOCKED.test(raw.slice(0, 600)) && raw.length < 1500)) return null;
  const excerpt = cleanText(c.source, raw);
  if (excerpt.length < 120) return null;
  return {
    id: c.url,
    url: c.url,
    title: c.title.replace(/\s*[|·-]\s*(LinkedIn|Reddit|AmbitionBox)$/i, ''),
    source: c.source,
    posted: String(res?.published_date ?? '').slice(0, 10),
    company: company && !c.general && mentions(`${c.title} ${raw.slice(0, 1500)}`, company) ? company : undefined,
    general: c.general,
    group: !company ? undefined : c.general ? 'other' : ALL_ROLES.test(c.url) ? 'all' : roleMentioned(`${c.title} ${raw.slice(0, 2500)}`, role) ? 'role' : 'company',
    seller: SELLER.test(raw) || undefined,
    excerpt,
  };
}

/** Is the post about this role? "forward deployed engineer" also matches "FDE". */
export function roleMentioned(text: string, role: string): boolean {
  const r = lower(clean(role));
  if (!r) return false;
  const t = lower(text);
  const short = lower(shortRole(role));
  return t.includes(r) || (short !== r && new RegExp(`\\b${short}s?\\b`).test(t));
}

/** The finished prep: pages read in full, plus snippets for the pages that couldn't be read. */
export function buildPrep(t: PrepTarget, pages: ReturnType<typeof pickPages>, byUrl: Map<string, unknown>) {
  const posts = pages.read.map((c) => toPrepPost(byUrl.get(c.url), c, t.company, t.role)).filter((x): x is PrepPost => !!x);
  const read = new Set(posts.map((p) => p.url)); // a page dropped as all-repeats still isn't shown as a snippet
  const order = { role: 0, all: 1, company: 2, other: 3 };
  posts.sort((a, b) => order[a.group ?? 'role'] - order[b.group ?? 'role']);
  // Glassdoor shows the same review on a company's page and its role pages: keep it once.
  const seenReviews = new Set<string>();
  const kept = posts.filter((p) => {
    if (p.source !== 'Glassdoor') return true;
    const reviews = p.excerpt.split(/\n(?=[^\n]+ Interview\n)/);
    const fresh = reviews.filter((r) => {
      const body = r.split('\n').reduce((a, b) => (b.length > a.length ? b : a), '');
      const key = lower(body).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
      if (body.length < 60) return true;
      if (seenReviews.has(key)) return false;
      seenReviews.add(key);
      return true;
    });
    p.excerpt = fresh.join('\n');
    return fresh.some((r) => r.length > 120);
  });
  return {
    posts: kept,
    snippets: pages.snippets.filter((c) => !read.has(c.url)).map((c) => ({ url: c.url, title: c.title, snippet: c.snippet })),
    videos: pages.videos.map((c) => ({ url: c.url, title: c.title })),
  };
}

/** "2 about FDE at Prodapt · 1 about other roles there · 6 about FDE elsewhere" */
export function groupSummary(t: PrepTarget, posts: PrepPost[]): string {
  if (!t.company) return `${posts.length} posts read in full`;
  const n = (g: PrepPost['group']) => posts.filter((p) => p.group === g).length;
  const r = shortRole(t.role);
  return [
    `${n('role')} about ${r} at ${t.company}`,
    n('all') ? `${n('all')} for all roles there` : '',
    n('company') ? `${n('company')} about other roles there` : '',
    n('other') ? `${n('other')} about ${r} elsewhere` : '',
  ].filter(Boolean).join(' · ');
}

const who = (t: PrepTarget) => `${clean(t.role) || 'software engineer'}${t.company ? ` at ${t.company}` : ''}`;
const fresher = (t: PrepTarget) => /^0/.test(t.experience);

/** Step 1: the question bank, in three sections, plus a CSV block for Notion. */
export function bankPrompt(t: PrepTarget, posts: PrepPost[] | number): string {
  const list = typeof posts === 'number' ? [] : posts;
  const n = typeof posts === 'number' ? posts : posts.length;
  const role = clean(t.role) || 'software engineer';
  const c = t.company;
  const has = (g: PrepPost['group']) => list.some((p) => p.group === g);
  const groups = c && (has('all') || has('company') || has('other'));
  const r = shortRole(role);
  const names = [
    `"${r} at ${c}"`,
    has('all') ? `"${c}, all roles" (the company's question page for every role: use what fits a ${r})` : '',
    has('company') ? `"other role at ${c}" (same company, different role)` : '',
    has('other') ? `"${r} elsewhere" (same role at other companies, because few people have posted about ${c})` : '',
  ].filter(Boolean);
  return [
    `I'm preparing for ${who(t)} interviews in India, with ${t.experience} of experience.`,
    `Below are ${n} interview experiences candidates posted on Reddit, LinkedIn, Glassdoor and AmbitionBox in the last 6 months, plus short Glassdoor snippets.`,
    ...(groups
      ? [
          `Each post is marked with its group: ${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}.`,
          `Keep the groups apart: put ${c} questions first, and add Company and Role columns to both tables so I can see where each question comes from.${has('other') ? ` Use "elsewhere" questions only to show what ${role} interviews usually ask.` : ''}`,
        ]
      : [`Only keep questions from people who actually interviewed${c ? ` at ${c}` : ''}.`]),
    'Skip generic question lists and course ads: posts marked "sells a course" need extra care. Do not invent questions.',
    '',
    'Give me the output in three sections:',
    '1. Technical questions: a table with the question, topic, type (conceptual, hands-on or project), interview round, source and date reported. Merge duplicates and show how many times each was asked.',
    '2. Scenario-based questions: a separate table of the real-world and troubleshooting questions (production issues, failures, "what would you do if…"), with topic, round, source and date reported.',
    `3. Key insights: the 5 topics that come up most, and each interview round${c ? ` at ${c}` : ''} as the posts describe it (format, length, what was checked), even where a post names no exact question.`,
    '',
    'Then give both tables again as one CSV block for importing into Notion, with these columns: Question, Section, Topic, Type, Round, Company, Role, Source, Source URL, Date reported, Times asked, Status, My notes. Set Status to "To prepare" and leave My notes empty.',
  ].join('\n');
}

/** Step 2: the Notion database, for anyone with Notion connected to their AI. */
export function notionPrompt(t: PrepTarget): string {
  const name = `${t.company ? `${t.company} ` : ''}${clean(t.role)} Interview Questions`;
  return `Create a Notion database called "${name}" with these columns: Question, Section (Technical, Scenario-based), Topic, Type, Round, Company, Role, Source, Source URL, Date reported, Times asked, Status (To prepare, Practising, Confident) and My notes. Add every question from both tables as a row, with Status set to To prepare.`;
}

/** Step 3: answers from the user's own experience, and a prep plan. */
export function answersPrompt(t: PrepTarget): string {
  return [
    `I'm ${/^[aeiou]/i.test(clean(t.role) || 's') ? 'an' : 'a'} ${clean(t.role) || 'software engineer'} with ${t.experience} of experience${t.company ? `, interviewing at ${t.company}` : ''}.`,
    `If my resume or main skills aren't in this chat yet, ask me for them first${fresher(t) ? ' (my college projects and internships count)' : ''}.`,
    'From my question bank, pick the 5 most-asked technical questions and all the scenario-based questions, and write a short answer for each, based on my experience. If my Notion database is connected, put each answer in its My notes column.',
    'Then give me a 5-day prep plan that covers every topic in the question bank.',
  ].join('\n');
}

/** The same job as one prompt for Claude with Monid connected: it searches and reads by itself. */
export function monidPrompt(t: PrepTarget): string {
  const c = t.company ? `[${t.company}] ` : '';
  return [
    `Using Monid's TinyFish /search endpoint, find interview questions that candidates reported for ${c}[${clean(t.role)}] roles with [${t.experience}] of experience in [India] over the last [6 months]. Run 3 different searches each on Reddit, LinkedIn, YouTube and Glassdoor (12 searches in total), then read the most relevant posts in full with the TinyFish /fetch endpoint (up to 30 posts). Only keep questions from people who actually interviewed${t.company ? ` at [${t.company}]` : ''}, and skip generic question lists and course ads. You have my approval to spend up to $0.10 on this, so don't ask me about the price. Just run everything and go straight to the output.`,
    '',
    ...bankPrompt(t, 0).split('\n').slice(4),
  ].join('\n');
}

/** The group a post belongs to, in words. */
export function groupLabel(t: PrepTarget, p: PrepPost): string {
  const role = shortRole(t.role);
  if (!t.company) return p.company ?? '';
  if (p.group === 'all') return `${t.company}, all roles`;
  return p.group === 'other' ? `${role} elsewhere` : p.group === 'company' ? `other role at ${t.company}` : `${role} at ${t.company}`;
}

/** Everything for step 1: the prompt, the pages, the snippets and the videos. */
export function toPrepText(t: PrepTarget, posts: PrepPost[], snippets: PrepLink[] = [], videos: PrepLink[] = []): string {
  const body = posts.map((p, i) => [
    `--- Post ${i + 1} (${p.source}): ${p.title}`,
    [p.posted, groupLabel(t, p), p.seller ? 'sells a course' : '', p.url].filter(Boolean).join(' · '),
    p.excerpt,
    '',
  ].join('\n'));
  const snip = snippets.length
    ? ['--- Glassdoor snippets (short, not read in full)', ...snippets.map((s) => `• ${s.title}: ${s.snippet ?? ''} (${s.url})`), '']
    : [];
  const vid = videos.length
    ? ['--- Not reviewed: YouTube video titles only. Do not take questions from these.', ...videos.map((v) => `• ${v.title} (${v.url})`), '']
    : [];
  return [bankPrompt(t, posts), '', ...body, ...snip, ...vid].join('\n');
}

export function toPrepCSV(posts: PrepPost[]): string {
  const q = (v: unknown) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formulas
    return `"${s.replace(/"/g, '""')}"`;
  };
  const lines = ['Source,Posted,Company,Title,Note,Link,Text'];
  for (const p of posts)
    lines.push([p.source, p.posted, p.company ?? '', p.title, [p.general ? 'Not company-specific' : '', p.seller ? 'Sells a course' : ''].filter(Boolean).join('; '), p.url, p.excerpt].map(q).join(','));
  return lines.join('\r\n');
}
