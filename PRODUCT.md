# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Freshers (0–1 year) and juniors (1–3 years) in India looking for their first or second tech job, mostly engineering graduates. They use it on a phone and on a laptop about equally, often as a morning check, and often arrive from a link shared in a WhatsApp batch group or a social post.

## Product Purpose

One run checks X, Reddit, LinkedIn and Naukri for the visitor's role and city, keeps only jobs whose title matches the role, sorts them into Freshers and Juniors by experience, drops anything older than 30 days and flags fee-charging "drives" and agency listings. An Interview prep tab collects recent Reddit interview-experience posts for the role and hands them to any AI with a ready prompt. Success: a fresher finds real, current openings for their role in one run and walks away with something to prepare from.

## Positioning

It searches the places freshers actually hear about drives (X and Reddit) alongside the job boards, in one list, sorted by experience level, with scam flags. It runs on the visitor's own Monid key, costs under a cent a run, and the code is open for anyone to deploy.

## Operating Context

A morning check before applying; links opened from WhatsApp groups; results exported to CSV or Sheets; interview prep pasted into Claude, ChatGPT or Gemini. Settings and the last run are saved on the device; jobs not seen before get a NEW tag.

## Capabilities and Constraints

- Inputs: role, city (optional), level (Freshers 0–1 yr, Juniors 1–3 yrs), Monid API key (or an access code on the owner's deployment).
- Outputs: per-source search status, a summary (matching jobs, drive posts, dropped as old, run cost), tabs for Freshers, Juniors, Drives and Interview prep, CSV download.
- A run takes up to a few minutes; searches finish independently and can fail one by one.
- The key is never stored on the server. Monid's free tier allows 50 calls an hour per key.

## Brand Commitments

Built by Jaydeep Karale (footer credit with links). Searches via Monid. Open source, MIT. No visual element is fixed: the redesign may replace the current look entirely.

## Evidence on Hand

Real Monid outputs in `fixtures/` (X, Reddit, LinkedIn, Naukri, Reddit interview posts). No testimonials or usage figures exist; none may be invented.

## Product Principles

- The tool comes first: the form and the results are the page.
- Honest about cost, speed and what failed.
- Protect freshers from scams: flags are visible, never buried.
- Calm for a first-timer: not dense, not corporate, not playful.

## Accessibility & Inclusion

Works on low-end Android phones and slow connections; readable at 390px; full keyboard use.
