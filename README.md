# Job tracker for freshers and juniors

One run checks **X, Reddit, LinkedIn and Naukri** for jobs and off-campus drives in India, then:

- keeps only jobs whose **title matches your role** (e.g. "forward deployed" for Forward Deployed Engineer, or "FDE"); the rest are hidden behind a toggle
- sorts every job into **Freshers (0–1 yr)** or **Juniors (1–3 yrs)**, using Naukri's experience range, or the years of experience in each LinkedIn job description
- throws out anything **older than 30 days** and anything senior
- removes duplicates
- flags posts that mention a **registration fee** and listings from **recruiting agencies**
- tags jobs you haven't seen in an earlier run as **NEW**
- exports everything to CSV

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

- `lib/searches.ts`: which searches run, from your role, city and levels
- `lib/sort.ts`: the sorting, filtering and flags
- `app/api/run/route.ts`: one server route that calls Monid. It only allows the 4 endpoints above and stores nothing.

## Deploy your own (free)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fjaydeepkarale%2Ffresher-job-tracker&project-name=fresher-job-tracker&repository-name=fresher-job-tracker)

That's all you need. Visitors paste their own Monid key in the page.

**Want your own key built in?** In your Vercel project, add two environment variables:

- `MONID_API_KEY`: your key from [app.monid.ai](https://app.monid.ai/access/api-keys)
- `ACCESS_CODE`: any password you choose

The page then asks for the access code instead of a key. Without the code, nobody else can spend your balance.

## Run it locally

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # sorting tests on saved real results
```

## Notes

- Your key goes from your browser to this app's server route and straight to Monid. It is never stored or logged. "Remember on this device" keeps it in your own browser's local storage.
- Before applying to anything from X or Telegram, find the same role on the company's own careers page. Real companies don't charge a fee to apply.

Built by [Jaydeep Karale](https://www.jaydeepkarale.com). MIT license.
