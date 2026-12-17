'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildSearches, estimate, type Level, type Search } from '@/lib/searches.ts';
import { safeUrl, sortResults, toCSV, type Result } from '@/lib/sort.ts';
import {
  answersPrompt, buildPrep, experienceFor, fetchRequests, groupLabel, groupSummary, monidPrompt, normalUrl, notionPrompt, pickPages, prepSearches, shortCompany, shortRole,
  toPrepCSV, toPrepPost, toPrepText, topCompanies, type PrepLink, type PrepPost, type PrepSearch, type PrepTarget,
} from '@/lib/prep.ts';
import type { Job } from '@/lib/sort.ts';

const REPO = 'https://github.com/jaydeepkarale/fresher-job-tracker';
type Status = { state: 'wait' | 'run' | 'ok' | 'err'; cost?: number; count?: number; error?: string };
type Tab = Level | 'Drives' | 'Interview prep';
const SOURCES = ['X', 'Reddit', 'LinkedIn', 'Naukri'] as const;
const LINE: Record<string, string> = { X: 'var(--x)', Reddit: 'var(--reddit)', LinkedIn: 'var(--linkedin)', Naukri: 'var(--naukri)' };
type Prep = { state: 'idle' | 'run' | 'done'; target: PrepTarget; posts: PrepPost[]; snippets: PrepLink[]; videos: PrepLink[]; step?: string; error?: string; note?: string };
type Call = { provider: string; endpoint: string; body?: Record<string, unknown>; query?: Record<string, unknown> };
const NO_PREP: Prep = { state: 'idle', target: { role: '', experience: '' }, posts: [], snippets: [], videos: [] };

/** One Monid call through /api/run. Slow ones keep running at Monid; check back for up to 4 minutes. */
async function callMonid(headers: Record<string, string>, c: Call): Promise<{ ok: boolean; output?: unknown; cost?: number; error?: string; status: number }> {
  let r = await fetch('/api/run', { method: 'POST', headers, body: JSON.stringify(c) });
  let j = await r.json();
  const giveUp = Date.now() + 240_000;
  while (r.ok && j.pending && Date.now() < giveUp) {
    r = await fetch('/api/run', { method: 'POST', headers, body: JSON.stringify({ runId: j.runId }) });
    j = await r.json();
  }
  if (j.pending) j = { ok: false, error: 'Still running after 4 minutes. Try again later.' };
  return { ok: r.ok && j.ok, output: j.output, cost: j.cost, error: j.error, status: r.status };
}

function save(text: string, name: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
}

const store = {
  get: (k: string) => (typeof window === 'undefined' ? null : window.localStorage.getItem(k)),
  set: (k: string, v: string) => window.localStorage.setItem(k, v),
  del: (k: string) => window.localStorage.removeItem(k),
};

export default function Page() {
  const [role, setRole] = useState('software engineer');
  const [location, setLocation] = useState('');
  const [levels, setLevels] = useState<Level[]>(['Freshers', 'Juniors']);
  const [key, setKey] = useState('');
  const [remember, setRemember] = useState(false);
  const [serverKey, setServerKey] = useState(false);
  const [code, setCode] = useState('');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [searches, setSearches] = useState<Search[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [tab, setTab] = useState<Tab>('Freshers');
  const [onlyNew, setOnlyNew] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [prep, setPrep] = useState<Prep>(NO_PREP);
  const [copied, setCopied] = useState('');
  const [prepCo, setPrepCo] = useState('');

  useEffect(() => {
    const k = store.get('monidKey');
    if (k) { setKey(k); setRemember(true); }
    const s = store.get('settings');
    if (s) try { const p = JSON.parse(s); setRole(p.role); setLocation(p.location); setLevels(p.levels); } catch {}
    const last = store.get('lastRun');
    if (last) try {
      const l = JSON.parse(last);
      setResult(l.result); setSearches(l.searches); setStatus(l.status); setFresh(new Set(l.fresh)); setTab(l.tab);
    } catch {}
    store.del('lastPrep'); // the Reddit-only prep this replaced
    const lp = store.get('lastPrep2');
    if (lp) try { const p = JSON.parse(lp); if (p?.target?.role) setPrep({ ...NO_PREP, ...p, state: 'done' }); } catch {}
    fetch('/api/config').then((r) => r.json()).then((c) => setServerKey(Boolean(c.serverKey))).catch(() => {});
  }, []);

  const planned = useMemo(() => buildSearches({ role, location, levels }), [role, location, levels]);
  const toggle = (l: Level) => setLevels((v) => (v.includes(l) ? (v.length > 1 ? v.filter((x) => x !== l) : v) : [...v, l]));

  function authHeaders() {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key.trim()) headers['x-monid-key'] = key.trim();
    else if (code.trim()) headers['x-access-code'] = code.trim();
    return headers;
  }

  /**
   * Interview prep for a role, or a company + role: 12 free web searches, then the best
   * Reddit, LinkedIn and AmbitionBox pages read in full. Too little about the company?
   * Add posts about the role in general, and say so.
   */
  async function runPrep(t: PrepTarget) {
    const headers = authHeaders();
    const empty = { target: t, posts: [], snippets: [], videos: [] };
    setPrep({ ...empty, state: 'run', step: `Searching Reddit, LinkedIn, AmbitionBox, Glassdoor and YouTube${t.company ? ` for ${t.company}` : ''}…` });
    const search = (list: PrepSearch[]) => Promise.all(list.map(async (s) => {
      try { const j = await callMonid(headers, s); return { search: s, output: j.ok ? j.output : null, error: j.ok ? undefined : j.error }; }
      catch { return { search: s, output: null, error: 'Network error' }; }
    }));
    const read = async (urls: string[]) => {
      const out = await Promise.all(fetchRequests(urls).map(async (r) => {
        try { const j = await callMonid(headers, r); return j.ok ? ((j.output as any)?.results ?? []) : []; }
        catch { return []; }
      }));
      for (const x of out.flat()) byUrl.set(normalUrl(String(x?.url ?? '')), x);
    };
    const byUrl = new Map<string, unknown>();
    const found = await search(prepSearches(t));
    let pages = pickPages(found, t.company);
    setPrep((p) => ({ ...p, step: `Reading ${pages.read.length} posts in full…` }));
    await read(pages.read.map((c) => c.url));
    let built = buildPrep(t, pages, byUrl);
    let note: string | undefined;
    // Few posts about the company? Add interview reports for the same role at other companies.
    // Few interviews for this exact role at the company? Add the role at other companies.
    const own = built.posts.filter((p) => p.group === 'role').length;
    const r = shortRole(t.role);
    if (t.company && own < 4 && found.some((f) => f.output)) {
      setPrep((p) => ({ ...p, step: `Only ${own} post${own === 1 ? '' : 's'} about ${r} at ${t.company}. Adding ${r} interviews at other companies…` }));
      const more = await search(prepSearches(t, new Date(), { general: true, only: ['Reddit', 'LinkedIn', 'AmbitionBox'] }));
      // Their own slots: the company's posts would otherwise fill every place.
      const have = new Set(pages.read.map((c) => c.url));
      const extra = pickPages(more, t.company).read.filter((c) => !have.has(c.url)).slice(0, 8);
      await read(extra.map((c) => c.url));
      pages = { ...pages, read: [...pages.read, ...extra] };
      built = buildPrep(t, pages, byUrl);
      note = `Only ${own} post${own === 1 ? ' was' : 's were'} about ${r} at ${t.company}, so this adds ${t.role} interviews at other companies, marked "${r} elsewhere". The prompt keeps them apart.`;
    }
    if (!built.posts.length && !built.snippets.length) {
      const err = found.every((f) => !f.output) ? found.find((f) => f.error)?.error : undefined;
      setPrep({ ...empty, state: 'done', error: err ? `The searches failed: ${err}` : undefined });
      return;
    }
    const done: Prep = { state: 'done', target: t, ...built, note };
    store.set('lastPrep2', JSON.stringify(done));
    setPrep(done);
  }

  /** Prep for the company of one job, with that job's experience range. */
  function prepJob(j: Job) {
    setTab('Interview prep');
    runPrep({ role, company: shortCompany(j.company), experience: experienceFor(j.level, j.experience) });
  }

  async function copy(text: string, which: string) {
    await navigator.clipboard.writeText(text);
    setCopied(which);
    setTimeout(() => setCopied(''), 2500);
  }

  async function run() {
    setRunning(true);
    setResult(null);
    store.set('settings', JSON.stringify({ role, location, levels }));
    if (remember && key) store.set('monidKey', key); else store.del('monidKey');
    const list = buildSearches({ role, location, levels });
    setSearches(list);
    setStatus(Object.fromEntries(list.map((s) => [s.id, { state: 'run' as const }])));
    const headers = authHeaders();

    const final: Record<string, Status> = {};
    const outputs = await Promise.all(list.map(async (s) => {
      try {
        const j = await callMonid(headers, s);
        const ok = j.ok;
        final[s.id] = ok ? { state: 'ok', cost: j.cost } : { state: 'err', cost: j.cost, error: j.error || `Error ${j.status}` };
        setStatus((st) => ({ ...st, [s.id]: final[s.id] }));
        return { search: s, output: ok ? j.output : null };
      } catch {
        final[s.id] = { state: 'err', error: 'Network error' };
        setStatus((st) => ({ ...st, [s.id]: final[s.id] }));
        return { search: s, output: null };
      }
    }));

    const res = sortResults(outputs, levels, role);
    // "New" = not in any earlier run on this device.
    const before: string[] = JSON.parse(store.get('seen') || '[]');
    const seenBefore = new Set(before);
    const all = [...res.jobs.map((j) => j.key), ...res.drives.map((d) => d.key)];
    const newKeys = before.length ? all.filter((k) => !seenBefore.has(k)) : [];
    setFresh(new Set(newKeys));
    store.set('lastRun', JSON.stringify({ result: res, searches: list, status: final, fresh: newKeys, tab: levels[0] }));
    store.set('seen', JSON.stringify([...new Set([...before, ...all])].slice(-5000)));
    setResult(res);
    setTab(levels[0]);
    setRunning(false);
  }

  const spent = Object.values(status).reduce((a, s) => a + (s.cost || 0), 0);
  const failed = Object.entries(status).filter(([, s]) => s.state === 'err');
  const shown = (j: { match?: boolean }) => showAll || j.match !== false;
  const count = (t: Tab) => (!result ? 0 : t === 'Interview prep' ? (prep.target.role === role ? prep.posts.length : 0) : t === 'Drives' ? result.drives.length : result.jobs.filter((j) => j.level === t && shown(j)).length);
  const offRole = result?.jobs.filter((j) => j.match === false).length ?? 0;
  const matched = (result?.jobs.length ?? 0) - offRole;
  const tabs: Tab[] = [...levels, 'Drives', 'Interview prep'];
  const canRun = !!key.trim() || (serverKey && !!code.trim());
  const roleTarget: PrepTarget = { role, experience: experienceFor(levels) };
  const prepFor: Prep = prep.target.role === role ? prep : { ...NO_PREP, target: roleTarget };
  const pt = prepFor.target;
  const slug = role.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'role';
  const prepSlug = `${pt.company ? `${pt.company.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-` : ''}${slug}`;
  const prepText = () => toPrepText(pt, prepFor.posts, prepFor.snippets, prepFor.videos);
  const jobs = result?.jobs.filter((j) => j.level === tab && shown(j) && (!onlyNew || fresh.has(j.key))) ?? [];
  const drives = result?.drives.filter((d) => !onlyNew || fresh.has(d.key)) ?? [];

  // The run drawn as a metro line: one station per source.
  const stations = SOURCES.map((src) => {
    const mine = searches.filter((x) => x.source === src);
    const st = mine.map((x) => status[x.id]?.state ?? 'wait');
    const ok = st.filter((x) => x === 'ok').length;
    const bad = st.filter((x) => x === 'err').length;
    const running = st.some((x) => x === 'run' || x === 'wait');
    const found = !result ? null
      : src === 'LinkedIn' || src === 'Naukri' ? result.jobs.filter((j) => j.source === src).length
      : result.drives.filter((d) => (src === 'Reddit') === d.where.startsWith('r/')).length;
    const unit = (src === 'LinkedIn' || src === 'Naukri' ? 'job' : 'post') + (found === 1 ? '' : 's');
    const error = mine.map((x) => status[x.id]?.error).find(Boolean);
    const state = running ? 'run' : ok === 0 && bad > 0 ? 'bad' : 'ok';
    const note = running ? `${ok + bad} of ${mine.length} done`
      : state === 'bad' ? (error && /charged|empty|key/i.test(error) ? error : 'Failed, not charged')
      : `${found ?? 0} ${unit}${bad ? ` · ${bad} failed` : ''}`;
    return { src, state, note, error, total: mine.length };
  });

  function download() {
    if (!result) return;
    save(toCSV(result.jobs, result.drives), `jobs-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  }

  return (
    <main className="shell">
      <header className="top">
        <div>
          <h1>Job tracker for freshers and juniors</h1>
          <p className="sub">X, Reddit, LinkedIn and Naukri in one run, sorted by experience, nothing older than 30 days, fee-charging drives flagged. Runs on your own Monid key, under a cent a run.</p>
        </div>
        <nav className="links" aria-label="About">
          <a href="#how">How it works</a>
          <a href={REPO} target="_blank" rel="noreferrer">Code on GitHub</a>
        </nav>
      </header>

      <section className="panel" aria-label="Search">
        <div className="form">
          <div className="f-role">
            <label htmlFor="role">Role</label>
            <input id="role" type="text" value={role} onChange={(e) => setRole(e.target.value)} placeholder="software engineer" />
          </div>
          <div className="f-city">
            <label htmlFor="loc">City <span className="opt">optional</span></label>
            <input id="loc" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="All of India" />
          </div>
          <div className="f-level">
            <span className="lbl" id="lvl">Level</span>
            <div className="levels" role="group" aria-labelledby="lvl">
              {(['Freshers', 'Juniors'] as Level[]).map((l) => (
                <button key={l} className="chip" aria-pressed={levels.includes(l)} onClick={() => toggle(l)} type="button">
                  {l} <small>{l === 'Freshers' ? '0–1 yr' : '1–3 yrs'}</small>
                </button>
              ))}
            </div>
          </div>
          <div className="f-run">
            <button className="btn" onClick={run} disabled={running || (!key.trim() && !(serverKey && code.trim()))}>
              {running ? 'Searching…' : <>Run <span className="num">· about ${estimate(planned).toFixed(4)}</span></>}
            </button>
          </div>
        </div>
        <div className="keyrow">
          <div className="f-key">
            <label htmlFor="key">Monid API key</label>
            <input id="key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="monid_live_…" />
            {serverKey && !key && (
              <input type="password" className="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Access code" aria-label="Access code" />
            )}
            <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device</label>
          </div>
          <p className="hint">
            Use a separate key just for this tracker, from <a href="https://app.monid.ai/access/api-keys" target="_blank" rel="noreferrer">app.monid.ai</a>, with a small balance or spending limit. You can revoke it any time.
            It goes from this page to Monid for these searches only and is never stored or logged on the server.
            Rather not share it? <a href={REPO} target="_blank" rel="noreferrer">Deploy your own copy</a>.
            {serverKey && <> This deployment has its own key: leave the key empty and enter the access code.</>}
          </p>
        </div>
      </section>

      {searches.length > 0 && (
        <section className="panel" aria-label="This run">
          <div className="route">
            <div className="route-top">
              <h2>{running ? 'Searching…' : 'This run'}</h2>
              <span className="num">{searches.length} searches · ${spent.toFixed(4)}</span>
            </div>
            <ol className="line">
              {stations.map((st, i) => (
                <li key={st.src} className={`stn ${st.state}`} style={{ ['--c' as string]: LINE[st.src], ['--next' as string]: LINE[SOURCES[i + 1] ?? st.src] }} title={st.error || undefined}>
                  <span className="dot" aria-hidden="true" />
                  <b>{st.src}</b>
                  <span className="note num">{st.note}</span>
                </li>
              ))}
            </ol>
          </div>
          {result && (
            <div className="summary num">
              <span><b>{matched}</b> jobs match your role</span>
              <span><b>{result.drives.length}</b> drive posts</span>
              <span><b>{result.dropped.old}</b> older than 30 days, dropped</span>
            </div>
          )}
          {failed.length > 0 && !running && (
            <p className="fail">
              {failed.length} search{failed.length > 1 ? 'es' : ''} failed: {[...new Set(failed.map(([, s]) => (s.error || '').replace(/\.$/, '')))].join('; ')}. Failed searches aren&apos;t charged.
            </p>
          )}
        </section>
      )}

      {result && (
        <section className="panel results" aria-label="Results">
          <div className="tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                {t === 'Interview prep' ? <><span className="wide">Interview prep</span><span className="narrow">Prep</span></> : t}
                {(t !== 'Interview prep' || count(t) > 0) && <span className="n num">{count(t)}</span>}
              </button>
            ))}
          </div>
          {tab !== 'Interview prep' && (
            <div className="tools">
              {fresh.size > 0 && (
                <label className="check"><input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Only new since last run <span className="num">({fresh.size})</span></label>
              )}
              {offRole > 0 && (
                <label className="check"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show <span className="num">{offRole}</span> that don&apos;t match the role</label>
              )}
              <button className="ghost" onClick={download}>Download CSV</button>
            </div>
          )}

          {tab === 'Interview prep' ? (
            <div className="prep">
              {prepFor.state === 'idle' && (
                <div className="prep-start">
                  <h2>Interview questions for &quot;{role}&quot;</h2>
                  <p>
                    What candidates in India were asked in the last 6 months: Reddit, LinkedIn and AmbitionBox posts read in full, plus Glassdoor snippets and YouTube links. Free.
                    Use <b>Prep</b> on any job for that company, or start here.
                  </p>
                  <div className="picks">
                    <button className="btn" onClick={() => runPrep(roleTarget)} disabled={!canRun}>Prepare for {role}</button>
                    {topCompanies(result.jobs).map((c) => (
                      <button key={c} className="ghost" onClick={() => runPrep({ ...roleTarget, company: c })} disabled={!canRun}>{c}</button>
                    ))}
                  </div>
                  <form
                    className="picks any-co"
                    onSubmit={(e) => { e.preventDefault(); const c = prepCo.trim(); if (c && canRun) runPrep({ ...roleTarget, company: c.slice(0, 60) }); }}
                  >
                    <label htmlFor="prep-co">Any company</label>
                    <input id="prep-co" type="text" value={prepCo} onChange={(e) => setPrepCo(e.target.value)} placeholder="Accenture" maxLength={60} autoComplete="off" />
                    <button className="ghost" type="submit" disabled={!canRun || !prepCo.trim()}>Prepare</button>
                  </form>
                  {!canRun && <p className="hint">Add your Monid API key above first.</p>}
                </div>
              )}
              {prepFor.state === 'run' && <p className="empty">{prep.step}</p>}
              {prepFor.state === 'done' && (prepFor.posts.length || prepFor.snippets.length ? (
                <>
                  <div className="prep-head">
                    <div>
                      <h2>{pt.company ?? 'Any company'} · {pt.role}</h2>
                      <p className="hint num">{pt.experience} · {groupSummary(pt, prepFor.posts)} · {prepFor.snippets.length} Glassdoor snippet{prepFor.snippets.length === 1 ? '' : 's'} · {prepFor.videos.length} video{prepFor.videos.length === 1 ? '' : 's'}</p>
                    </div>
                    <div className="prep-tools">
                      <button className="ghost" onClick={() => runPrep(pt)} disabled={!canRun}>Refresh</button>
                      <button className="ghost" onClick={() => setPrep(NO_PREP)}>Another company</button>
                    </div>
                  </div>
                  {prepFor.note && <p className="note">{prepFor.note}</p>}

                  <ol className="steps">
                    <li>
                      <h3>Build the question bank</h3>
                      <p>Paste into Claude, ChatGPT, Gemini or any AI. You get the technical and scenario-based questions as tables, how often each was asked, the top 5 topics, what the rounds are like, and a CSV for Notion.</p>
                      <div className="prep-tools">
                        <button className="btn" onClick={() => copy(prepText(), 'bank')}>{copied === 'bank' ? 'Copied' : 'Copy for any AI'}</button>
                        <button className="ghost" onClick={() => save(prepText(), `interview-prep-${prepSlug}.txt`, 'text/plain;charset=utf-8')}>Download .txt</button>
                        <button className="ghost" onClick={() => save(toPrepCSV(prepFor.posts), `interview-posts-${prepSlug}.csv`, 'text/csv;charset=utf-8')}>Posts as CSV</button>
                      </div>
                    </li>
                    <li>
                      <h3>Put it in Notion</h3>
                      <p>Notion connected to your AI? Paste this next. If not, save the CSV block from step 1 as a .csv file and import it in Notion.</p>
                      <div className="prep-tools">
                        <button className="ghost" onClick={() => copy(notionPrompt(pt), 'notion')}>{copied === 'notion' ? 'Copied' : 'Copy Notion prompt'}</button>
                      </div>
                    </li>
                    <li>
                      <h3>Get your answers</h3>
                      <p>Short answers from your own experience for the most-asked questions, and a 5-day plan. Your AI asks for your resume first.</p>
                      <div className="prep-tools">
                        <button className="ghost" onClick={() => copy(answersPrompt(pt), 'answers')}>{copied === 'answers' ? 'Copied' : 'Copy answers prompt'}</button>
                      </div>
                    </li>
                  </ol>
                  <p className="hint">
                    Use Claude with Monid connected? <button className="linkbtn" onClick={() => copy(monidPrompt(pt), 'monid')}>{copied === 'monid' ? 'Copied' : 'Copy one prompt that searches and reads by itself'}</button>, up to 30 posts for about $0.10.
                  </p>

                  {prepFor.posts.length > 0 && (
                    <div className="posts">
                      {prepFor.posts.map((p) => (
                        <article key={p.id} className="post">
                          <div className="post-meta num">
                            <span className="src" style={{ ['--c' as string]: p.source === 'Reddit' ? 'var(--reddit)' : p.source === 'LinkedIn' ? 'var(--linkedin)' : p.source === 'Glassdoor' ? 'var(--ok)' : 'var(--naukri)' }}><i aria-hidden="true" />{p.source}</span>
                            {(pt.company || p.company) && <span className={`tag ${p.group === 'other' ? 'warn-soft' : 'co'}`}>{groupLabel(pt, p)}</span>}
                            {p.seller && <span className="tag warn">Sells a course</span>}
                            {p.posted && <span>{p.posted}</span>}
                          </div>
                          <h3>{safeUrl(p.url) ? <a href={safeUrl(p.url)} target="_blank" rel="noopener noreferrer">{p.title}</a> : p.title}</h3>
                          <p className="excerpt">{p.excerpt}</p>
                        </article>
                      ))}
                    </div>
                  )}

                  {prepFor.snippets.length > 0 && (
                    <section className="extra">
                      <h3>Glassdoor snippets</h3>
                      <p className="hint">Short search snippets only. Glassdoor doesn&apos;t let the tracker read the full page.</p>
                      <ul>
                        {prepFor.snippets.map((x) => (
                          <li key={x.url}>{safeUrl(x.url) ? <a href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}<span>{x.snippet}</span></li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {prepFor.videos.length > 0 && (
                    <section className="extra">
                      <h3>Videos to watch</h3>
                      <p className="hint">Not read by the tracker. Video titles only. Many are general prep or course promos, not someone&apos;s own interview. Check before you rely on them.</p>
                      <ul>
                        {prepFor.videos.map((x) => (
                          <li key={x.url}>{safeUrl(x.url) ? <a href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">{x.title}</a> : x.title}</li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              ) : (
                <div className="prep-start">
                  <p className="empty" style={{ padding: 0, textAlign: 'left' }}>{prepFor.error || `No recent interview posts for ${pt.company ? `${pt.company} ` : ''}"${pt.role}". Try a broader role name, like "data analyst" instead of "junior data analyst".`}</p>
                  <div className="picks">
                    <button className="ghost" onClick={() => runPrep(pt)} disabled={!canRun}>Try again</button>
                    {pt.company && <button className="ghost" onClick={() => runPrep(roleTarget)} disabled={!canRun}>Any company instead</button>}
                  </div>
                </div>
              ))}
            </div>
          ) : tab === 'Drives' ? (
            drives.length ? (
              <ul className="rows">
                {drives.map((d) => (
                  <li key={d.key} className="row drive">
                    <div className="row-main">
                      {safeUrl(d.url) ? <a href={safeUrl(d.url)} target="_blank" rel="noopener noreferrer">{d.text}</a> : <span>{d.text}</span>}
                      <div className="tags">{fresh.has(d.key) && <span className="tag new">NEW</span>}{d.flags.map((f) => <span key={f} className="tag warn">{f}</span>)}</div>
                    </div>
                    <div className="row-meta num">
                      <span className="src" style={{ ['--c' as string]: d.where.startsWith('r/') ? 'var(--reddit)' : 'var(--x)' }}><i aria-hidden="true" />{d.where}</span>
                      <span>{d.posted}</span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : <p className="empty">No drive posts this time.</p>
          ) : jobs.length ? (
            <>
              <table className="jobs">
                <thead><tr><th>Role</th><th>Company</th><th>Experience</th><th>Location</th><th>Salary</th><th>Posted</th><th>Source</th><th><span className="sr">Interview prep</span></th></tr></thead>
                <tbody className="num">
                  {jobs.map((j) => (
                    <tr key={j.key} className={j.match === false ? 'off' : undefined}>
                      <td>
                        {safeUrl(j.url) ? <a href={safeUrl(j.url)} target="_blank" rel="noopener noreferrer">{j.title}</a> : j.title}
                        {(fresh.has(j.key) || j.flags.length > 0) && <div className="tags">{fresh.has(j.key) && <span className="tag new">NEW</span>}{j.flags.map((f) => <span key={f} className="tag warn">{f}</span>)}</div>}
                      </td>
                      <td className="co">{j.company}</td>
                      <td className="m">{j.experience || '—'}</td>
                      <td className="m loc">{j.location}</td>
                      <td className="m">{j.salary && j.salary !== 'Not disclosed' ? j.salary : '—'}</td>
                      <td className="m">{j.posted}</td>
                      <td className="m"><span className="src" style={{ ['--c' as string]: LINE[j.source] }}><i aria-hidden="true" />{j.source}</span></td>
                      <td>{!j.flags.includes('Agency') && <button className="mini" onClick={() => prepJob(j)} disabled={!canRun} title={`Interview questions for ${shortCompany(j.company)}`}>Prep</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="rows cards">
                {jobs.map((j) => (
                  <li key={j.key} className={`row${j.match === false ? ' off' : ''}`}>
                    <div className="row-main">
                      {safeUrl(j.url) ? <a href={safeUrl(j.url)} target="_blank" rel="noopener noreferrer">{j.title}</a> : <span>{j.title}</span>}
                      <div className="row-meta num">
                        <span className="src" style={{ ['--c' as string]: LINE[j.source] }}><i aria-hidden="true" />{j.company}</span>
                        <span>{j.experience || '—'}</span>
                        <span>{j.posted}</span>
                        {!j.flags.includes('Agency') && <button className="mini" onClick={() => prepJob(j)} disabled={!canRun}>Prep</button>}
                      </div>
                      {(fresh.has(j.key) || j.flags.length > 0) && <div className="tags">{fresh.has(j.key) && <span className="tag new">NEW</span>}{j.flags.map((f) => <span key={f} className="tag warn">{f}</span>)}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : <p className="empty">No {tab.toLowerCase()} jobs that match &quot;{role}&quot; right now.{offRole > 0 && !showAll ? ' Tick "Show … that don\'t match the role" to see related roles.' : ''}</p>}
        </section>
      )}

      <section className="notes" id="how" aria-label="How it works">
        <div><h2>Before you apply</h2><p>Open the company&apos;s own careers page and find the same role there. A real company never charges a registration fee.</p></div>
        <div><h2>Run it every morning</h2><p>Your settings are saved on this device, and jobs you haven&apos;t seen in an earlier run get a NEW tag.</p></div>
        <div><h2>Your own copy</h2><p>The code is open. <a href={REPO} target="_blank" rel="noreferrer">Deploy it to Vercel for free</a> with your own key.</p></div>
      </section>

      <footer>
        Built by <a href="https://www.jaydeepkarale.com" target="_blank" rel="noreferrer">Jaydeep Karale</a> · searches via <a href="https://monid.ai" target="_blank" rel="noreferrer">Monid</a> · <a href={REPO} target="_blank" rel="noreferrer">code on GitHub</a> · MIT
      </footer>
    </main>
  );
}
