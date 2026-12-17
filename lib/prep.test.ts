// Checks interview prep against real Monid output saved in fixtures/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortCompany, shortRole, topCompanies, experienceFor, prepSearches, pickPages, fetchRequests, toPrepPost, toPrepText, toPrepCSV, monidPrompt, answersPrompt, normalUrl, buildPrep, groupSummary, notionPrompt } from './prep.ts';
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
  assert.deepEqual(s.filter((x) => x.source === 'Reddit').map((x) => x.label), ['Infosys interview experience', 'Infosys interview questions', 'Infosys AI engineer interview']);
  assert.equal(shortRole('forward deployed engineer'), 'FDE');
  assert.equal(prepSearches({ role: 'forward deployed engineer', company: 'Prodapt', experience: '' })[2].label, 'Prodapt FDE interview');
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

const fde = { role: 'forward deployed engineer', company: 'Prodapt', experience: '1–3 years' };
const prodaptPages = () => {
  const out = fx('prep-prodapt-search');
  const s = prepSearches(fde);
  return pickPages(Object.keys(out).map((src) => ({ search: s.find((x) => x.source === src)!, output: out[src] })), 'Prodapt');
};

test('company run: reads Glassdoor and company-wide pages, skips job ads and the company\'s own posts', () => {
  const { read } = prodaptPages();
  const urls = read.map((c) => c.url);
  assert.ok(urls.some((u) => /glassdoor\.com\/Interview\/Prodapt-Solutions-Interview-Questions/.test(u)));
  assert.ok(urls.some((u) => /ambitionbox\.com\/interviews\/prodapt-solutions-interview-questions/.test(u)));
  assert.ok(read.filter((c) => c.source === 'Reddit').length >= 3);
  assert.ok(!urls.some((u) => /\/jobs\/|\/in\/|\/company\/|\/posts\/prodapt_/.test(u)), urls.join('\n'));
  assert.ok(read.every((c) => /prodapt/i.test(c.title + c.url + c.snippet)));
});

test('company run: groups posts, snippets drop pages that were read', () => {
  const pages = prodaptPages();
  const by = new Map(fx('prep-prodapt-fetch').results.map((r: any) => [normalUrl(r.url), r]));
  const { posts, snippets } = buildPrep(fde, pages, by as Map<string, unknown>);
  const gd = posts.find((p) => p.source === 'Glassdoor')!;
  assert.equal(gd.group, 'all');
  assert.match(gd.excerpt, /hackathon round\+ technical round/);
  assert.doesNotMatch(gd.excerpt, /Skip to content|Answer question/);
  assert.ok(!snippets.some((x) => x.url === gd.url));
  assert.ok(!posts.some((p) => /security check/.test(p.excerpt)));
  assert.match(groupSummary(fde, posts), /^\d+ about FDE at Prodapt · 1 for all roles there/);
  const txt = toPrepText(fde, [...posts, { ...gd, id: 'x', url: 'x', group: 'other' }]);
  assert.match(txt, /Keep the groups apart/);
  assert.match(txt, /FDE elsewhere/);
  assert.match(txt, /Company, Role, Source/);
  assert.match(notionPrompt(fde), /Round, Company, Role, Source/);
});

test('role-wide fallback skips hiring news, pay and how-to articles', () => {
  const titles = [
    'We turned the final round of our FDE hiring into a live build-and-defend',
    'Sarvam AI compensation for ~3.5 YOE for Senior FDE (Forward Deployed Engineer?',
    'How to Pass the Scale AI Forward Deployed Engineer Interview: What the Process Actually Looks Like',
    'AWS Forward Deployed Engineer Role: $1M Salary, 4 Key Skills',
    'Recent C3 AI Forward Deployed Engineer interview experience — coding + technical design?',
  ];
  const output = { results: titles.map((title, i) => ({ title, url: `https://www.reddit.com/r/x/comments/${i}/y`, snippet: '' })) };
  const s = prepSearches(fde, new Date(), { general: true, only: ['Reddit'] })[0];
  assert.deepEqual(pickPages([{ search: s, output }], 'Prodapt').read.map((c) => c.title), [titles[4]]);
});

test('company run: drops joining threads, passing mentions, "happy to join" and unrelated videos', () => {
  const r = (title: string, i: number, snippet = '') => ({ title, url: `https://www.reddit.com/r/x/comments/r${i}/y`, snippet });
  const reddit = [
    r('i recently got placed on campus in prodapt. can anyone share more about the company or process for fresher.', 1),
    r('Prodapt campus hiring 2026 - hackathon', 2),
    r('Regarding Internship', 3, 'Prodapt HR round internship'),
    r('Infosys Round 1', 4, 'one guy got caught cheating on prodapt interview'),
    r('Got prodapt offer from on campus placement', 5),
    r('Prodapt', 6, 'oa then hackathon and interview'),
    r('Anyone from PRODAPT - 2026 Batch?', 7),
  ];
  const li = [{ title: "Karthik V's Post", url: 'https://www.linkedin.com/posts/karthik_newbeginnings-prodapt-activity-1', snippet: 'Happy to join Prodapt. Thanks for the smooth interview process' }];
  const yt = [
    { title: 'From SIDTM to EY-Parthenon - Alumni Podcast', url: 'https://www.youtube.com/watch?v=a', snippet: 'interview' },
    { title: 'Prodapt interview experience 2026', url: 'https://www.youtube.com/watch?v=b', snippet: '' },
  ];
  const s = prepSearches(fde);
  const by = (src: string) => s.find((x) => x.source === src)!;
  const p = pickPages([{ search: by('Reddit'), output: { results: reddit } }, { search: by('LinkedIn'), output: { results: li } }, { search: by('YouTube'), output: { results: yt } }], 'Prodapt');
  assert.deepEqual(p.read.map((c) => c.url.match(/r\d/)?.[0]).sort(), ['r1', 'r2', 'r6']);
  assert.deepEqual(p.videos.map((v) => v.title), ['Prodapt interview experience 2026']);
});

test('AmbitionBox company page: labelled all roles, clutter removed, more room', () => {
  const q = (n: number) => `Awas asked\n1mo ago\nQ. Question number ${n} about root cause analysis?\nAns.\nAn answer.`;
  const raw = [
    'menu', '# Prodapt Interview Questions and Answers', 'Updated on 7 Dec, 2026', 'Popular Designations', q(1),
    '## AMBITIONBOX COMMUNITIES NEW', 'Design', '4 YOE in UX/UI and still jobless', '0 Comment', 'Share', 'Explore more on AmbitionBox communities',
    q(2), 'Rate your company', '🤫 100% anonymous', 'How was your last interview experience?', 'Share interview',
    'Jobseekers also viewed', '* HCL Group Interview Questions', '  •', '  533 interviews', '* Cybage Interview Questions', '  221 interviews',
    ...Array.from({ length: 60 }, (_, i) => q(i + 3)),
  ].join('\n');
  const c = { url: 'https://www.ambitionbox.com/interviews/prodapt-solutions-interview-questions', title: 'Prodapt Interview Questions', snippet: '', source: 'AmbitionBox' as const, score: 0 };
  const post = toPrepPost({ text: raw }, c, 'Prodapt', fde.role)!;
  assert.equal(post.group, 'all');
  assert.doesNotMatch(post.excerpt, /COMMUNITIES|jobless|Jobseekers|HCL|Rate your company|anonymous/);
  assert.match(post.excerpt, /Question number 40/);
  assert.ok(post.excerpt.length > 3500);
  assert.match(toPrepText(fde, [post]), /"Prodapt, all roles"/);
  assert.equal(groupSummary(fde, [post]), '0 about FDE at Prodapt · 1 for all roles there');
});

test('skips shortlisting and placement-query threads', () => {
  const r = (title: string, i: number) => ({ title, url: `https://www.reddit.com/r/x/comments/q${i}/y`, snippet: '' });
  const output = { results: [r('shortlisting for Axa global, Prodapt, Dassault System?', 1), r('Prodapt placement Query : r/Vit', 2), r('Prodapt shortlisting process and interview rounds', 3)] };
  const p = pickPages([{ search: prepSearches(fde)[0], output }], 'Prodapt');
  assert.deepEqual(p.read.map((c) => c.url.match(/q\d/)?.[0]), ['q3']);
});

test('a Glassdoor review on two pages is kept once; a tool plug is flagged', () => {
  const review = 'The selection process consisted of a hackathon followed by a technical interview and an HR interview, with SQL and Java.';
  const page = (date: string, extra: string) => `Skip to content\n### Software Engineer Interview\n${date}\nAccepted offer\n${review}\n### Software Developer Interview\n17 Aug 2026\n${extra}`;
  const gd = (url: string, text: string) => ({ url, title: 'Prodapt Interview', snippet: '', source: 'Glassdoor' as const, score: 0, text });
  const a = gd('https://www.glassdoor.com/Interview/Prodapt-Solutions-Interview-Questions-E518979.htm', page('Aug 31, 2026', 'I cleared the online test and the hackathon, then a technical round on AI and resume projects, then HR.'.padEnd(200, '.')));
  const b = gd('https://www.glassdoor.co.in/Interview/Prodapt-Solutions-Software-Developer-Interview-Questions-EI_IE518979.0,17_KO18,36.htm', page('31 Aug 2026', 'The assessment had aptitude, reasoning and verbal MCQs and one medium to hard programming question.'.padEnd(200, '.')));
  const by = new Map([[a.url, { text: a.text.repeat(1) }], [b.url, { text: b.text }]]);
  const { posts } = buildPrep(fde, { read: [a, b], snippets: [], videos: [] }, by as Map<string, unknown>);
  const all = posts.map((p) => p.excerpt).join('\n');
  assert.equal(all.split('The selection process').length - 1, 1);
  assert.match(all, /aptitude, reasoning/);
  const li = toPrepPost({ text: 'Wrapped up a five-week FDE interview loop. '.repeat(10) + 'To practise it, our free AI agent at AgileWOW gives a scorecard' }, { url: 'https://www.linkedin.com/posts/x', title: 'FDE interview', snippet: '', source: 'LinkedIn', score: 0 }, 'Prodapt', fde.role)!;
  assert.equal(li.seller, true);
});

test('LinkedIn sign-in wall is not a post; "an AI engineer"', () => {
  const wall = 'Agree & Join LinkedIn\nBy clicking Continue, you agree to LinkedIn’s User Agreement, Privacy Policy, and Cookie Policy.\n'.repeat(3);
  assert.equal(toPrepPost({ text: wall }, { url: 'https://www.linkedin.com/posts/x', title: '#accenture', snippet: '', source: 'LinkedIn', score: 0 }, 'Accenture', 'AI engineer'), null);
  assert.match(answersPrompt({ role: 'AI engineer', company: 'Accenture', experience: '1–3 years' }), /^I'm an AI engineer/);
});
