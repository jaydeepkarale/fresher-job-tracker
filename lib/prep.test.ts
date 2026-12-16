// Checks interview prep against real Monid output saved in fixtures/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortCompany, topCompanies, prepSearches, pickPosts, toPrepPost, toPrepText, toPrepCSV } from './prep.ts';
import type { Job } from './sort.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), 'utf8'));
const job = (company: string, extra: Partial<Job> = {}) => ({ company, flags: [], match: true, ...extra }) as unknown as Job;

test('short company names', () => {
  assert.equal(shortCompany('Amazon Development Centre India Pvt Ltd'), 'Amazon');
  assert.equal(shortCompany('Tata Consultancy Services Limited'), 'Tata Consultancy');
  assert.equal(shortCompany('Infosys'), 'Infosys');
});

test('top companies skip agencies and off-role jobs', () => {
  const jobs = [job('Infosys Ltd'), job('Infosys'), job('Amazon'), job('Hire Agency', { flags: ['Agency'] }), job('Hire Agency', { flags: ['Agency'] }), job('Wipro', { match: false }), job('Wipro', { match: false })];
  assert.deepEqual(topCompanies(jobs), ['Infosys', 'Amazon']);
});

test('searches are short and free', () => {
  const s = prepSearches('data analyst', ['Amazon']);
  assert.deepEqual(s.map((x) => x.label), ['data analyst interview experience', 'data analyst interview questions', 'Amazon interview experience']);
  assert.equal(s[2].company, 'Amazon');
  assert.ok(s.every((x) => x.endpoint === '/free/reddit/search'));
});

test('picks interview posts, company posts first, no repeats', () => {
  const out = fx('prep-search');
  const search = prepSearches('software engineer', ['Amazon']);
  const picked = pickPosts([{ search: search[0], output: out }, { search: search[2], output: out }]);
  assert.equal(picked.length, out.posts.length);
  assert.ok(picked.every((f) => f.company === 'Amazon'));
  const noisy = { posts: [{ id: 'a', url: 'u', title: 'Why am I not getting interviews?' }, { id: 'b', url: 'u', title: 'Lunch thread' }] };
  assert.equal(pickPosts([{ search: search[0], output: noisy }]).length, 0);
});

test('post card, prompt and CSV', () => {
  const p = toPrepPost(fx('prep-post'), 'Amazon')!;
  assert.equal(p.posted.length, 10);
  assert.match(p.excerpt, /Rotten Oranges/);
  assert.doesNotMatch(p.excerpt, /\]\(https/);
  const txt = toPrepText('software engineer', [p]);
  assert.match(txt, /Technical, Scenario-based and Behavioural/);
  assert.match(txt, /Post 1: Amazon/);
  const csv = toPrepCSV([{ ...p, title: '=HYPERLINK("x")' }]);
  assert.match(csv, /"'=HYPERLINK/);
});
