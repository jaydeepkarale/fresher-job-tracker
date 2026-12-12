// Checks the sorting against real result files saved from Monid runs (fixtures/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { levelFromExperience, levelFromLinkedIn, roleMatcher, yearsFromText, sortResults, rowsOf } from './sort.ts';
import { buildSearches } from './searches.ts';

const fx = (n: string) => JSON.parse(readFileSync(new URL(`../fixtures/${n}.json`, import.meta.url), 'utf8'));
const today = new Date('2026-12-12T08:00:00Z');

test('experience ranges', () => {
  assert.equal(levelFromExperience('0-2 Yrs'), 'Freshers');
  assert.equal(levelFromExperience('0-3 Yrs'), 'Freshers');
  assert.equal(levelFromExperience('1-3 Yrs'), 'Juniors');
  assert.equal(levelFromExperience('2-5 Yrs'), 'Juniors');
  assert.equal(levelFromExperience('3-6 Yrs'), null);
  assert.equal(levelFromExperience('5-10 Yrs'), null);
});

test('linkedin levels', () => {
  assert.equal(levelFromLinkedIn('Software Engineer, New Grad', '', '').level, 'Freshers');
  assert.equal(levelFromLinkedIn('Software Development Engineer II', '', '').level, null);
  assert.equal(levelFromLinkedIn('Senior Software Engineer', '', '').level, null);
  assert.equal(levelFromLinkedIn('SDE-2', '', '').level, null);
  assert.equal(levelFromLinkedIn('Forward Deployed Engineer', 'We need 0-2 years of experience in Python.', '').level, 'Freshers');
  assert.equal(levelFromLinkedIn('Forward Deployed Engineer', 'Requires 1+ years experience with LLMs.', '').level, 'Juniors');
  assert.equal(levelFromLinkedIn('Forward Deployed Engineer', 'At least 5 years of experience.', '').level, null);
  assert.equal(levelFromLinkedIn('Forward Deployed Engineer', '', 'Mid-Senior level').level, null);
  assert.equal(levelFromLinkedIn('Forward Deployed Engineer', '', '').experience, 'not stated');
  assert.equal(yearsFromText('Team of 20 people. 3 to 5 yrs of relevant experience.'), 3);
});

test('role match', () => {
  const fde = roleMatcher('forward deployed engineer');
  assert.ok(fde('Forward Deployed Engineer'));
  assert.ok(fde('Forward Deployment Engineer, AI'));
  assert.ok(!fde('Solutions Engineer'));
  assert.ok(!fde('Applied AI Engineer'));
  assert.ok(fde('Cyber App FDE (AI Assets)'));
  assert.equal(levelFromLinkedIn('AVP- Fullstack AI Engineer', '', '').level, null);
  const swe = roleMatcher('software engineer');
  assert.ok(swe('Software Engineer - Product Engineering'));
  assert.ok(swe('Java Developer'));
  assert.ok(!swe('Customer Service Representative'));
  const da = roleMatcher('data analyst');
  assert.ok(da('Data Analyst Intern'));
  assert.ok(!da('Data Engineer'));
});

test('real files: rows are found, old ones dropped, senior ones dropped', () => {
  const s = buildSearches({ role: 'software engineer', location: '', levels: ['Freshers', 'Juniors'] }, today);
  const by = (src: string) => s.find((x) => x.source === src)!;
  for (const n of ['naukri', 'linkedin', 'reddit', 'x']) assert.ok(rowsOf(fx(n)).length > 0, n);
  const r = sortResults(
    [
      { search: by('Naukri'), output: fx('naukri') },
      { search: by('LinkedIn'), output: fx('linkedin') },
      { search: by('Reddit'), output: fx('reddit') },
      { search: by('X'), output: fx('x') },
    ],
    ['Freshers', 'Juniors'],
    'software engineer',
    today,
  );
  assert.ok(r.jobs.length > 0);
  assert.ok(r.dropped.old > 0);
  for (const j of r.jobs) assert.ok(j.posted >= '2026-11-12', j.posted);
  for (const j of r.jobs) if (j.source === 'Naukri') assert.match(j.experience, /^[0-2]-/);
  assert.ok(r.jobs.some((j) => /new grad/i.test(j.title) && j.level === 'Freshers'));
  console.log(`jobs ${r.jobs.length} drives ${r.drives.length}`, r.dropped);
});
