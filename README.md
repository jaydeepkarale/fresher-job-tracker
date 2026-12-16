# Job tracker for freshers and juniors

One run checks **X, Reddit, LinkedIn and Naukri** for jobs and off-campus drives in India, then:

- keeps only jobs whose **title matches your role** (e.g. "forward deployed" for Forward Deployed Engineer, or "FDE"); the rest are hidden behind a toggle
- sorts every job into **Freshers (0–1 yr)** or **Juniors (1–3 yrs)**, using Naukri's experience range, or the years of experience in each LinkedIn job description
- throws out anything **older than 30 days** and anything senior
- removes duplicates
- flags posts that mention a **registration fee** and listings from **recruiting agencies**
- tags jobs you haven't seen in an earlier run as **NEW**
- exports everything to CSV
- **Interview prep**: one button finds recent interview experiences on Reddit for your role and the top 3 companies in your results, then gives you a copy-paste bundle with a prompt for Claude, ChatGPT or any AI to pull out the questions (technical, scenario-based, behavioural), write answers from your resume and make a 7-day study plan. Free.

A run is 9 searches and costs about **0.2 cents**. X and Reddit are on Monid's free tier.

**Try it:** [tracker.jaydeepkarale.com](https://tracker.jaydeepkarale.com) (bring your own Monid key)

## How it works

The searches go through [Monid](https://monid.ai), which gives one API for hundreds of data sources.

| Source | What it finds | Monid endpoint | Cost |
|---|---|---|---|
| X | Drive announcements, usually within a day | `sft /free/x/search` | free |
| Reddit | Drive dates, rounds, people who sat them | `sft /free/reddit/search` | free |
| LinkedIn | Your role in your city, last month, with full descriptions (2 pages) | `crawl4ai /linkedin/jobs` | ~$0.00013 per search |
| Naukri | Your role in your city, with experience range and salary | `everyinfra /naukri/search` | ~$0.0014 per 50 jobs |
| Reddit posts | Interview prep: the text of up to 12 interview-experience posts | `sft /free/reddit/post` | free |

Monid's free tier allows 50 calls an hour per key. A job run uses 6 of them and interview prep about 17.

- `lib/searches.ts`: which searches run, from your role, city and levels
- `lib/sort.ts`: the sorting, filtering and flags
- `lib/prep.ts`: interview prep searches, post picking, the AI prompt and its CSV
- `app/api/run/route.ts`: one server route that calls Monid. It only allows the 5 endpoints above and stores nothing.

## Deploy your own (free)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjaydeepkarale%2Ffresher-job-tracker&project-name=fresher-job-tracker&repository-name=fresher-job-tracker)

That's all you need. Visitors paste their own Monid key in the page.

**Want your own key built in?** In your Vercel project, add two environment variables:

- `MONID_API_KEY`: your key from [app.monid.ai](https://app.monid.ai/access/api-keys)
- `ACCESS_CODE`: a random password of at least 12 characters (shorter codes switch the server key off). Don't pick a word or a name: let a password manager generate one, or run `openssl rand -base64 18`.

The page then asks for the access code instead of a key. Without the code, nobody else can spend your balance.

The app serves `/sitemap.xml`, `/robots.txt` and its link previews using your Vercel production domain. To use a different address, set `SITE_URL` (for example `https://jobs.example.com`).

## Run it locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # sorting tests on saved real results
```

## Security: how your Monid key is handled

**On the hosted site (bring your own key)**

- The key goes from your browser over HTTPS to this app's one server route, which passes it to Monid for that search. It is never written to a database, file or log. The only log line per search is the endpoint, status and cost.
- The route only runs the 5 endpoints above, each capped at 2 cents with Monid's `maxCost`, so it can't be used to run anything else with your key.
- "Remember on this device" is off by default. When on, the key sits in your own browser's local storage.
- The page sends a Content-Security-Policy that blocks outside scripts, framing and any connection except to this site. That way nothing injected into the page could send your key elsewhere.
- Job and post links from LinkedIn, Naukri, X and Reddit are accepted only if they are plain `http(s)` links. CSV cells that start with `=`, `+`, `-` or `@` are escaped, so a job title can't become a spreadsheet formula.

**What this can't fix:** you are trusting the server you send the key to. The code is open, but you can't prove a hosted site runs exactly this code. So:

- use a **separate Monid key** just for this tracker, keep a small balance on it, and revoke it when you're done
- or **deploy your own copy** (above), where the key never leaves your Vercel project

**On your own deployment (key built in)**

- `MONID_API_KEY` stays on the server and never reaches the browser.
- Visitors need `ACCESS_CODE`, which is checked in constant time and must be at least 12 characters. Each wrong guess waits 1.5 seconds.
- After 5 different wrong codes from one visitor, or 30 from everyone, the server stops checking codes for 15 minutes, so the code can't be guessed by sending many requests at once. The same wrong code sent again doesn't count, so a typo won't lock you out. During a lockout you can still paste your Monid key directly.
- These counts are kept in the server's memory, one count per running instance. For a hard limit across all instances, add a Vercel Firewall rule: in your project, open **Firewall → Configure → Add rule**, set **Request Path** starts with `/api/run` and **Request Header** `x-access-code` exists, then choose **Rate Limit** with 60 requests per 60 seconds by IP.

## Notes

- Before applying to anything from X or Telegram, find the same role on the company's own careers page. Real companies don't charge a fee to apply.

Built by [Jaydeep Karale](https://www.jaydeepkarale.com). MIT license.
