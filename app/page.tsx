'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildSearches, estimate, type Level, type Search } from '@/lib/searches.ts';
import { safeUrl, sortResults, toCSV, type Result } from '@/lib/sort.ts';
import { MAX_POSTS, pickPosts, postRequest, prepSearches, toPrepCSV, toPrepPost, toPrepText, topCompanies, type PrepPost } from '@/lib/prep.ts';

const REPO = 'https://github.com/jaydeepkarale/fresher-job-tracker';
type Status = { state: 'wait' | 'run' | 'ok' | 'err'; cost?: number; count?: number; error?: string };
type Tab = Level | 'Drives' | 'Interview prep';
type Prep = { state: 'idle' | 'run' | 'done'; role: string; posts: PrepPost[]; step?: string; error?: string };
type Call = { provider: string; endpoint: string; body: Record<string, unknown> };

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
  const [prep, setPrep] = useState<Prep>({ state: 'idle', role: '', posts: [] });
  const [copied, setCopied] = useState(false);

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
    const lp = store.get('lastPrep');
    if (lp) try { const p = JSON.parse(lp); setPrep({ state: 'done', role: p.role, posts: p.posts }); } catch {}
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

  /** Interview prep: Reddit searches for the role and top companies, then read the best posts. Free. */
  async function runPrep() {
    if (!result) return;
    const headers = authHeaders();
    const list = prepSearches(role, topCompanies(result.jobs));
    setPrep({ state: 'run', role, posts: [], step: `Searching Reddit (${list.length} searches)…` });
    const found = await Promise.all(list.map(async (s) => {
      try { const j = await callMonid(headers, s); return { search: s, output: j.ok ? j.output : null, error: j.ok ? undefined : j.error }; }
      catch { return { search: s, output: null, error: 'Network error' }; }
    }));
    const picked = pickPosts(found);
    if (!picked.length) {
      const err = found.find((f) => f.error)?.error;
      setPrep({ state: 'done', role, posts: [], error: err ? `Reddit search failed: ${err}` : undefined });
      return;
    }
    // Read each post's text, 3 at a time. If one can't be read, keep what the search gave.
    const posts: PrepPost[] = new Array(picked.length);
    let done = 0;
    let next = 0;
    const worker = async () => {
      while (next < picked.length) {
        const i = next++;
        const f = picked[i];
        let full = f.post;
        try { const j = await callMonid(headers, postRequest(f.post.url)); if (j.ok && j.output) full = j.output; } catch {}
        posts[i] = toPrepPost(full, f.company)!;
        done++;
        setPrep((p) => ({ ...p, step: `Reading posts: ${done} of ${picked.length}…` }));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    const kept = posts.filter(Boolean);
    store.set('lastPrep', JSON.stringify({ role, posts: kept }));
    setPrep({ state: 'done', role, posts: kept });
  }

  async function copyPrep() {
    await navigator.clipboard.writeText(toPrepText(prep.role, prep.posts));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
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
  const count = (t: Tab) => (!result ? 0 : t === 'Interview prep' ? (prep.role === role ? prep.posts.length : 0) : t === 'Drives' ? result.drives.length : result.jobs.filter((j) => j.level === t && shown(j)).length);
  const offRole = result?.jobs.filter((j) => j.match === false).length ?? 0;
  const matched = (result?.jobs.length ?? 0) - offRole;
  const tabs: Tab[] = [...levels, 'Drives', 'Interview prep'];
  const prepFor = prep.role === role ? prep : { state: 'idle' as const, role, posts: [] as PrepPost[] };
  const slug = role.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'role';
  const jobs = result?.jobs.filter((j) => j.level === tab && shown(j) && (!onlyNew || fresh.has(j.key))) ?? [];
  const drives = result?.drives.filter((d) => !onlyNew || fresh.has(d.key)) ?? [];

  function download() {
    if (!result) return;
    save(toCSV(result.jobs, result.drives), `jobs-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8');
  }

  return (
    <main className="wrap">
      <div className="kicker">Freshers + juniors · India · X, Reddit, LinkedIn, Naukri</div>
      <h1>Job tracker for <span className="hl">freshers and juniors</span></h1>
      <p className="lede">
        One run checks 4 sources, keeps the jobs that match your role, sorts them by experience level, throws out anything older than 30 days and flags fee-charging &quot;drives&quot;.
        Runs on your own Monid key. Under a cent a run.
      </p>

      <section className="card form">
        <div>
          <label htmlFor="role">Role</label>
          <input id="role" type="text" value={role} onChange={(e) => setRole(e.target.value)} placeholder="software engineer" />
        </div>
        <div>
          <label htmlFor="loc">City (optional)</label>
          <input id="loc" type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="All of India" />
        </div>
        <div>
          <label>Level</label>
          <div className="levels">
            {(['Freshers', 'Juniors'] as Level[]).map((l) => (
              <button key={l} className="chip" aria-pressed={levels.includes(l)} onClick={() => toggle(l)} type="button">
                {l} <small>{l === 'Freshers' ? '0–1 yr' : '1–3 yrs'}</small>
              </button>
            ))}
          </div>
        </div>
        <div className="keyrow">
          <div>
            <label htmlFor="key">Monid API key</label>
            <input id="key" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="monid_live_…" />
            <div className="remember">
              <input id="rem" type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              <label htmlFor="rem" style={{ margin: 0, textTransform: 'none', letterSpacing: 0, fontFamily: 'inherit', fontWeight: 400 }}>Remember on this device</label>
            </div>
            <p className="hint">
              Use a separate key just for this tracker, from <a href="https://app.monid.ai/access/api-keys" target="_blank" rel="noreferrer">app.monid.ai</a>, and keep a small balance or spending limit on it. You can revoke it any time.
              It goes from this page to Monid for these searches only, and is never stored or logged on the server.
              Rather not share it at all? <a href={REPO} target="_blank" rel="noreferrer">Deploy your own copy</a>.
              {serverKey && <> This deployment has its own key: leave this empty and enter the access code instead.</>}
            </p>
            {serverKey && !key && (
              <input type="password" style={{ marginTop: 8 }} value={code} onChange={(e) => setCode(e.target.value)} placeholder="Access code" aria-label="Access code" />
            )}
          </div>
          <div style={{ textAlign: 'right' }}>
            <button className="run" onClick={run} disabled={running || (!key.trim() && !(serverKey && code.trim()))}>
              {running ? 'Searching…' : 'Run'}
            </button>
            <p className="hint">{planned.length} searches · about ${estimate(planned).toFixed(4)}</p>
          </div>
        </div>
      </section>

      {searches.length > 0 && (
        <div className="status">
          {searches.map((s) => {
            const st = status[s.id] ?? { state: 'wait' };
            return (
              <span key={s.id} className={`st ${st.state}`} title={st.error || ''}>
                {s.source}: {s.label} {st.state === 'run' ? '…' : st.state === 'ok' ? '✓' : st.state === 'err' ? '✕' : ''}
              </span>
            );
          })}
        </div>
      )}

      {failed.length > 0 && !running && (
        <p className="hint" style={{ color: 'var(--red)' }}>
          {failed.length} search{failed.length > 1 ? 'es' : ''} failed: {[...new Set(failed.map(([, s]) => s.error))].join('; ')}. Failed searches aren&apos;t charged.
        </p>
      )}

      {result && (
        <>
          <div className="summary">
            <span><b>{matched}</b> jobs that match your role</span>
            <span><b>{result.drives.length}</b> drive posts</span>
            <span><b>{result.dropped.old}</b> older than 30 days, thrown out</span>
            <span className="pen">This run cost ${spent.toFixed(4)}</span>
          </div>

          <div className="tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t} role="tab" className="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
                {t}{(t !== 'Interview prep' || count(t) > 0) && <span>{count(t)}</span>}
              </button>
            ))}
            {tab !== 'Interview prep' && <div className="tools">
              {fresh.size > 0 && (
                <label className="remember" style={{ marginTop: 0 }}>
                  <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} /> Only new since last run ({fresh.size})
                </label>
              )}
              {offRole > 0 && (
                <label className="remember" style={{ marginTop: 0 }}>
                  <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show {offRole} that don&apos;t match the role
                </label>
              )}
              <button className="ghost" onClick={download}>Download CSV</button>
            </div>}
          </div>

          <div className="card tablecard">
            {tab === 'Interview prep' ? (
              <div className="prep">
                {prepFor.state === 'idle' && (
                  <div className="prep-start">
                    <h2>Interview questions for &quot;{role}&quot;</h2>
                    <p>
                      Recent interview experiences people posted on Reddit for this role
                      {topCompanies(result.jobs).length > 0 && <>, plus {topCompanies(result.jobs).join(', ')} from your results</>}.
                      Up to {MAX_POSTS} posts. Free.
                    </p>
                    <button className="run" onClick={runPrep} disabled={!key.trim() && !(serverKey && code.trim())}>Prepare for this role</button>
                  </div>
                )}
                {prepFor.state === 'run' && <p className="empty">{prep.step}</p>}
                {prepFor.state === 'done' && (prepFor.posts.length ? (
                  <>
                    <div className="prep-tools">
                      <button className="run small" onClick={copyPrep}>{copied ? 'Copied ✓' : 'Copy for any AI'}</button>
                      <button className="ghost" onClick={() => save(toPrepCSV(prepFor.posts), `interview-prep-${slug}.csv`, 'text/csv;charset=utf-8')}>Download CSV</button>
                      <button className="ghost" onClick={() => save(toPrepText(prepFor.role, prepFor.posts), `interview-prep-${slug}.txt`, 'text/plain;charset=utf-8')}>Download .txt</button>
                      <button className="ghost" onClick={runPrep}>Refresh</button>
                    </div>
                    <p className="hint">
                      Paste it into Claude, ChatGPT, Gemini or any AI. It comes with a prompt that pulls out every question, groups them into technical, scenario-based and behavioural,
                      then asks for your resume to write answers and a 7-day study plan.
                    </p>
                    <div className="posts">
                      {prepFor.posts.map((p) => (
                        <article key={p.id} className="post">
                          <div className="post-meta">
                            {p.company && <span className="tag new">{p.company}</span>}
                            r/{p.subreddit} · {p.posted} · ▲{p.likes} · {p.comments} comments
                          </div>
                          <h3>{safeUrl(p.url) ? <a href={safeUrl(p.url)} target="_blank" rel="noopener noreferrer">{p.title}</a> : p.title}</h3>
                          {p.excerpt ? <p className="excerpt">{p.excerpt}</p> : <p className="hint">No text in the post. The answers are in the comments.</p>}
                        </article>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="prep-start">
                    <p className="empty" style={{ padding: 0 }}>{prepFor.error || `No recent interview posts for "${role}" on Reddit. Try a broader role name, like "data analyst" instead of "junior data analyst".`}</p>
                    <button className="ghost" onClick={runPrep}>Try again</button>
                  </div>
                ))}
              </div>
            ) : tab === 'Drives' ? (
              drives.length ? (
                <table>
                  <thead><tr><th>Posted</th><th>Where</th><th>Post</th></tr></thead>
                  <tbody>
                    {drives.map((d) => (
                      <tr key={d.key}>
                        <td className="m">{d.posted}</td>
                        <td className="m">{d.where}</td>
                        <td>
                          {safeUrl(d.url) ? <a href={safeUrl(d.url)} target="_blank" rel="noopener noreferrer">{d.text}</a> : d.text}
                          <div>{fresh.has(d.key) && <span className="tag new">NEW</span>}{d.flags.map((f) => <span key={f} className="tag warn">{f}</span>)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="empty">No drive posts this time.</p>
            ) : jobs.length ? (
              <table>
                <thead><tr><th>Posted</th><th>Company</th><th>Role</th><th>Experience</th><th>Location</th><th>Salary</th><th>Source</th></tr></thead>
                <tbody>
                  {jobs.map((j) => (
                    <tr key={j.key} style={j.match === false ? { opacity: 0.5 } : undefined}>
                      <td className="m">{j.posted}</td>
                      <td>{j.company}<div>{fresh.has(j.key) && <span className="tag new">NEW</span>}{j.flags.map((f) => <span key={f} className="tag warn">{f}</span>)}</div></td>
                      <td>{safeUrl(j.url) ? <a href={safeUrl(j.url)} target="_blank" rel="noopener noreferrer">{j.title}</a> : j.title}</td>
                      <td className="m">{j.experience || '—'}</td>
                      <td>{j.location}</td>
                      <td className="m">{j.salary && j.salary !== 'Not disclosed' ? j.salary : '—'}</td>
                      <td className="m">{j.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="empty">No {tab.toLowerCase()} jobs that match &quot;{role}&quot; right now.{offRole > 0 && !showAll ? ' Tick "Show … that don\'t match" to see related roles.' : ''}</p>}
          </div>
        </>
      )}

      <section className="note">
        <div><h2>Before you apply</h2>Open the company&apos;s own careers page and find the same role there. A real company never charges a registration fee.</div>
        <div><h2>Run it every morning</h2>Your settings are saved on this device, and jobs you haven&apos;t seen in an earlier run get a NEW tag.</div>
        <div><h2>Your own copy</h2>The code is open. <a href={REPO} target="_blank" rel="noreferrer">Deploy it to Vercel for free</a> with your own key.</div>
      </section>

      <footer>
        Built by <a href="https://www.jaydeepkarale.com" target="_blank" rel="noreferrer">Jaydeep Karale</a> · searches via <a href="https://monid.ai" target="_blank" rel="noreferrer">Monid</a> · <a href={REPO} target="_blank" rel="noreferrer">code on GitHub</a> · MIT
      </footer>
    </main>
  );
}
