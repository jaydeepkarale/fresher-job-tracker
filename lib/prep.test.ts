// Checks interview prep against real Monid output saved in fixtures/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortCompany, topCompanies, experienceFor, prepSearches, pickPages, fetchRequests, toPrepPost, toPrepText, toPrepCSV, monidPrompt, answersPrompt, normalUrl } from './prep.ts';
import type { Job } from './sort.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), 'utf8'));
const job = (company: string, extra: Partial<Job> = {}) => ({ company, flags: [], match: true, ...extra }) as unknown as Job;
const target = { role: 'AI engineer', experience: '1–3 years' };

test('short company names', () => {
  assert.equal(shortCompany('Amazon Development Centre India Pvt Ltd'), 'Amazon');
  assert.equal(shortCompany('Tata Consultancy Services Limited'), 'Tata Consultancy');
});

test('top companies skip agencies and off-role jobs', () => {
  const jobs = [job('Infosys Ltd'), job('Infosys'), job('Amazon'), job('Hire Agency', { flags: ['Agency'] }), job('Hire Agency', { flags: ['Agency'] }), job('Wipro', { match: false }), job('Wipro', { match: false })];
  assert.deepEqual(topCompanies(jobs), ['Infosys', 'Amazon']);
});

test('experience comes from the job, else the level', () => {
  assert.equal(experienceFor('Freshers'), '0–1 years');
  assert.equal(experienceFor('Juniors'), '1–3 years');
  assert.equal(experienceFor(['Freshers', 'Juniors']), '0–3 years');
  assert.equal(experienceFor('Freshers', '0-2 Yrs'), '0–2 years');
  assert.equal(experienceFor('Juniors', 'Not disclosed'), '1–3 years');
});

test('12 free searches on the five sites, last 6 months', () => {
  const s = prepSearches({ ...target, company: 'Infosys' }, new Date('2026-12-16'));
  assert.equal(s.length, 12);
  assert.ok(s.every((x) => x.endpoint === '/free/search' && x.query.after_date === '2026-06-16'));
  assert.equal(s.filter((x) => x.source === 'Reddit').length, 3);
  assert.match(s[0].label, /^Infosys AI engineer interview experience$/);
  assert.equal(prepSearches(target, new Date(), { general: true, only: ['Reddit'] })[0].label, 'AI engineer interview experience');
});

test('sorts results into pages to read, Glassdoor snippets and YouTube links', () => {
  const out = fx('prep-web-search');
  const searches = prepSearches(target);
  const bySource = (src: string) => searches.find((s) => s.source === src)!;
  const { read, snippets, videos } = pickPages(Object.keys(out).map((src) => ({ search: bySource(src), output: out[src] })));
  assert.ok(read.length >= 8 && read.length <= 15);
  assert.ok(read.every((c) => ['Reddit', 'LinkedIn', 'AmbitionBox'].includes(c.source)));
  assert.ok(read.some((c) => /Deloitte/.test(c.title)));
  assert.ok(!read.some((c) => /\/profiles\//.test(c.url)), 'generic AmbitionBox lists are not read');
  assert.ok(snippets.every((c) => c.source === 'Glassdoor' && !/bowl$/i.test(c.title)));
  assert.ok(videos.length > 0 && videos.length <= 5 && videos.every((v) => /watch\?v=/.test(v.url)));
  assert.equal(new Set(videos.map((v) => v.url)).size, videos.length, 'no repeated videos');
  assert.deepEqual(fetchRequests(read.map((c) => c.url)).map((r) => r.body.urls.length), read.length > 10 ? [10, read.length - 10] : [read.length]);
});

test('company mode keeps that company first and drops other companies', () => {
  const out = fx('prep-web-search');
  const s = prepSearches({ ...target, company: 'Deloitte' }).find((x) => x.source === 'LinkedIn')!;
  const { read } = pickPages([{ search: s, output: out.LinkedIn }], 'Deloitte');
  assert.match(read[0].title, /Deloitte/);
  assert.ok(!read.some((c) => /PwC|Accenture/.test(c.title)));
});

test('reads pages, skips captchas, strips Reddit ads', () => {
  const f = fx('prep-fetch').results;
  const cand = (url: string, source: any) => ({ url, title: 't', snippet: '', source, score: 0 });
  const reddit = toPrepPost(f[0], cand(normalUrl(f[0].url), 'Reddit'))!;
  assert.match(reddit.excerpt, /Design a RAG for pdfs/);
  assert.doesNotMatch(reddit.excerpt, /Coca-Cola|Game day|Open comment sort/);
  assert.equal(reddit.posted, '2026-06-17');
  const ab = toPrepPost(f[1], cand(f[1].url, 'AmbitionBox'))!;
  assert.match(ab.excerpt, /^# EY/);
  assert.doesNotMatch(ab.excerpt, /Add your answer/);
  assert.equal(toPrepPost(f[2], cand(f[2].url, 'AmbitionBox')), null, 'captcha page is dropped');
});

test('text for the AI, the prompts and the CSV', () => {
  const posts = [{ id: 'u', url: 'https://x', title: '=HYPERLINK("x")', source: 'LinkedIn' as const, posted: '2026-10-01', seller: true, excerpt: 'Q1' }];
  const txt = toPrepText({ ...target, company: 'PwC' }, posts, [{ url: 'g', title: 'G', snippet: 's' }], [{ url: 'v', title: 'V' }]);
  assert.match(txt, /AI engineer at PwC interviews in India, with 1–3 years/);
  assert.match(txt, /Scenario-based questions/);
  assert.match(txt, /sells a course/);
  assert.match(txt, /Not reviewed: YouTube/);
  assert.match(monidPrompt(target), /TinyFish \/search.*\[AI engineer\].*\[1–3 years\]/s);
  assert.match(answersPrompt({ role: 'data analyst', experience: '0–1 years' }), /college projects/);
  assert.match(toPrepCSV(posts), /"'=HYPERLINK/);
});
