// Turns raw Monid results into one clean list: jobs by level, plus drive posts.
import type { Level, Search } from './searches.ts';

export interface Job {
  key: string;
  company: string;
  title: string;
  experience: string;
  location: string;
  salary: string;
  posted: string; // YYYY-MM-DD
  source: 'LinkedIn' | 'Naukri';
  url: string;
  level: Level;
  /** Title contains the role's own words (e.g. "forward deployed"). */
  match: boolean;
  flags: string[];
}

export interface Drive {
  key: string;
  where: string;
  posted: string;
  text: string;
  url: string;
  flags: string[];
}

export interface Result {
  jobs: Job[];
  drives: Drive[];
  dropped: { old: number; tooSenior: number; notADrive: number; duplicate: number };
}

type Row = Record<string, any>;

/** Finds the list of rows in a provider's output, whatever it is called. */
export function rowsOf(output: unknown): Row[] {
  if (Array.isArray(output)) return output.length && typeof output[0] === 'object' ? (output as Row[]) : [];
  if (output && typeof output === 'object') {
    for (const k of ['results', 'rows', 'posts', 'jobs', 'items', 'data']) {
      const r = rowsOf((output as Row)[k]);
      if (r.length) return r;
    }
    for (const v of Object.values(output as Row)) {
      const r = rowsOf(v);
      if (r.length) return r;
    }
  }
  return [];
}

const SENIOR = /\b(senior|sr|lead|staff|principal|architect|manager|head|director|a?vp|vice president|II|III|IV)\b|\b(sde|engineer|developer)[ -]?[23]\b/i;
const FRESHER = /new ?grad|graduate|university|fresher|trainee|\bintern(ship)?\b|campus|entry[- ]level|apprentice|\bGET\b/i;
const DRIVE = /hiring|fresher|off ?campus|\bintern|graduate|\bbatch\b|walk-?in|drive/i;
const FEE = /(registration|processing|security|training|joining)\s*(fee|charges?|amount|deposit)|refundable|pay\s*(₹|rs\.?|inr)\s*\d+/i;
const AGENCY = /consultan|recruit|staffing|placement|manpower|hr services|talent solutions|outsourcing/i;

/** Only plain web links from job data; anything else (javascript:, data:, …) is dropped. */
export function safeUrl(u: unknown): string {
  try {
    const url = new URL(String(u ?? ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

const strip = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

/** Experience range like "0-2 Yrs" decides the tab. Anything starting at 3+ years is dropped. */
export function levelFromExperience(exp: string): Level | null {
  const m = /(\d+)\s*-\s*(\d+)/.exec(exp || '');
  if (!m) return null;
  const min = Number(m[1]);
  if (min === 0) return 'Freshers';
  if (min <= 2) return 'Juniors';
  return null;
}

/** Years of experience asked for in a job description: "0-2 years", "1+ yrs", "2 to 4 years of experience". */
export function yearsFromText(text: string): number | null {
  const re = /(\d{1,2})\s*(?:\+|plus)?\s*(?:(?:-|–|to)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?)/gi;
  for (const m of text.matchAll(re)) {
    const near = text.slice(Math.max(0, m.index! - 60), m.index! + m[0].length + 60);
    if (/experience|exp\b/i.test(near)) return Number(m[1]);
  }
  return null;
}

/** LinkedIn has no experience field: use the title, then the description, then LinkedIn's seniority label. */
export function levelFromLinkedIn(title: string, description: string, seniority: string): { level: Level | null; experience: string } {
  if (FRESHER.test(title)) return { level: 'Freshers', experience: 'entry level' };
  if (SENIOR.test(title)) return { level: null, experience: '' };
  const y = yearsFromText(description);
  if (y !== null) return { level: y === 0 ? 'Freshers' : y <= 2 ? 'Juniors' : null, experience: `${y}+ yrs` };
  if (/intern|entry/i.test(seniority)) return { level: 'Freshers', experience: 'entry level' };
  if (/associate/i.test(seniority)) return { level: 'Juniors', experience: 'associate' };
  if (/mid|senior|director|executive/i.test(seniority)) return { level: null, experience: '' };
  return { level: 'Juniors', experience: 'not stated' };
}

const GENERIC = new Set(['engineer', 'engineering', 'developer', 'development', 'software', 'sde', 'programmer', 'specialist',
  'associate', 'junior', 'senior', 'fresher', 'freshers', 'intern', 'trainee', 'graduate', 'role', 'job', 'jobs', 'the', 'and', 'of', 'for', 'in', 'a', 'an', '&']);

/** Does a job title fit the role? Uses the role's specific words ("forward deployed"); for plain roles, the main noun. */
export function roleMatcher(role: string): (title: string) => boolean {
  const words = role.toLowerCase().split(/[^a-z0-9+#.]+/).filter(Boolean);
  const key = words.filter((w) => !GENERIC.has(w));
  const stem = (w: string) => (w.length > 5 ? w.slice(0, w.length - 2) : w);
  if (key.length) {
    const res = key.map((w) => new RegExp(`\\b${stem(w).replace(/[.+#]/g, '\\$&')}`, 'i'));
    // Also the short form: "FDE" for forward deployed engineer.
    const acro = words.length >= 2 ? new RegExp(`\\b${words.map((w) => w[0]).join('')}\\b`, 'i') : null;
    return (t) => res.every((r) => r.test(t)) || (acro?.test(t) ?? false);
  }
  const nouns = words.length ? words : ['engineer'];
  const broad = /engineer|developer|\bsde\b|programmer/i;
  return (t) => nouns.some((w) => t.toLowerCase().includes(w)) || broad.test(t);
}

export function sortResults(
  batches: { search: Search; output: unknown }[],
  levels: Level[],
  role = '',
  today = new Date(),
  maxAgeDays = 30,
): Result {
  const cutoff = new Date(today.getTime() - maxAgeDays * 864e5).toISOString().slice(0, 10);
  const dropped = { old: 0, tooSenior: 0, notADrive: 0, duplicate: 0 };
  const jobs: Job[] = [];
  const drives: Drive[] = [];
  const seen = new Set<string>();
  const fits = roleMatcher(role);

  for (const { search, output } of batches) {
    for (const r of rowsOf(output)) {
      if (search.source === 'Naukri' || search.source === 'LinkedIn') {
        const naukri = search.source === 'Naukri';
        const title = strip(String(r.title ?? ''));
        const company = strip(String((naukri ? r.company_name : r.company) ?? ''));
        const posted = String((naukri ? r.posted_at : r.posted_on) ?? '').slice(0, 10);
        const url = safeUrl(r.url);
        if (!title || !url) continue;
        if (posted && posted < cutoff) { dropped.old++; continue; }
        const li = naukri ? null : levelFromLinkedIn(title, strip(String(r.description ?? '')), String(r.seniority ?? ''));
        const experience = naukri ? String(r.experience ?? '') : li!.experience;
        const level = naukri ? levelFromExperience(experience) : li!.level;
        if (!level || !levels.includes(level)) { dropped.tooSenior++; continue; }
        const key = `${company}|${title}`.toLowerCase();
        if (seen.has(key)) { dropped.duplicate++; continue; }
        seen.add(key);
        const flags: string[] = [];
        if (AGENCY.test(company)) flags.push('Agency');
        if (naukri && FEE.test(String(r.text ?? ''))) flags.push('Mentions a fee');
        jobs.push({
          key, company, title, experience, posted, level, flags, match: fits(title),
          location: strip(String(r.location ?? '')),
          salary: strip(String(r.salary ?? '')),
          source: search.source,
          url,
        });
      } else {
        const text = strip([r.title, r.text].filter(Boolean).join(' — '));
        const posted = String(r.postedAt ?? '').slice(0, 10);
        const url = safeUrl(r.url);
        if (!text || !url) continue;
        if (posted && posted < cutoff) { dropped.old++; continue; }
        if (!DRIVE.test(text)) { dropped.notADrive++; continue; }
        const key = url;
        if (seen.has(key)) { dropped.duplicate++; continue; }
        seen.add(key);
        const where = search.source === 'Reddit' ? `r/${r.subreddit ?? ''}` : `@${r.author?.handle ?? ''}`;
        drives.push({ key, where, posted, text: text.length > 280 ? text.slice(0, 277) + '…' : text, url: key, flags: FEE.test(text) ? ['Mentions a fee'] : [] });
      }
    }
  }
  const newest = (a: { posted: string }, b: { posted: string }) => b.posted.localeCompare(a.posted);
  return { jobs: jobs.sort(newest), drives: drives.sort(newest), dropped };
}

export function toCSV(jobs: Job[], drives: Drive[]): string {
  // Quote every cell, and stop spreadsheet apps from treating job text as a formula.
  const q = (v: string) => {
    const t = String(v);
    return `"${(/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""')}"`;
  };
  const lines = [['Tab', 'Matches role', 'Company / where', 'Role / post', 'Experience', 'Location', 'Salary', 'Posted', 'Source', 'Flags', 'Link'].map(q).join(',')];
  for (const j of jobs) lines.push([j.level, j.match ? 'yes' : 'no', j.company, j.title, j.experience, j.location, j.salary, j.posted, j.source, j.flags.join('; '), j.url].map(q).join(','));
  for (const d of drives) lines.push(['Drives', '', d.where, d.text, '', '', '', d.posted, d.where.startsWith('r/') ? 'Reddit' : 'X', d.flags.join('; '), d.url].map(q).join(','));
  return '﻿' + lines.join('\r\n');
}
