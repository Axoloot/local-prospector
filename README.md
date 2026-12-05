# Local Prospector

Find local businesses that need a new website, grade the site they have, and get a call script.

Type a town or postcode, and you get a map and a ranked list of businesses. Each website is graded A–F on
five criteria, and every lead gets a score: the worse the web presence, the better the prospect. One click
writes a French phone pitch from what the audit found.

## Quick start

Needs Node.js 22.9 or newer.

```bash
npm install
cp .env.example .env      # optional, see "Keys" below
npm start
```

Set `APP_PASSWORD` in `.env` if other people can reach your computer on the network.

Open http://localhost:3000, type a place (for example `Annecy` or `69003`), choose a radius and categories, and search.
Grading starts right away, 3 sites at a time, while you browse the list.

## Deploy on Vercel

The app runs on Vercel as one serverless function (`api/index.js`), which serves both the pages and the API so the
password covers everything. Each website audit is its own request, run 3 at a time by the browser.

1. **Import the repo:** [vercel.com/new](https://vercel.com/new) → pick this repository → Framework preset "Other",
   no build command. Don't deploy yet if it asks; it will refuse to run without a password anyway.
2. **Add a database:** in the project, Storage → Marketplace → **Upstash for Redis** (free tier) → connect it to the
   project. That sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Without it, leads are kept in `/tmp` and lost often.
3. **Environment variables** (Settings → Environment Variables):
   - `APP_PASSWORD` (required): you sign in on a login page and stay signed in for 30 days on that device (`SESSION_DAYS` to change it). Changing the password signs out every device. Scripts can still use HTTP Basic auth with user `admin`.
   - `PAGESPEED_API_KEY` (recommended), and optionally `ANTHROPIC_API_KEY`, `GOOGLE_PLACES_API_KEY`, `MY_NAME`, `MY_CITY`, `MY_PHONE`, `MY_EMAIL`.
4. **Deploy** (or Redeploy after changing variables).

Notes:
- Keys live only in Vercel's environment variables, never in the repo. Anyone with the password can spend your
  PageSpeed, Claude and Google quotas, so share it carefully.
- Vercel's free Hobby plan is for personal, non-commercial use. Prospecting for your business may need the Pro plan.
- Functions may run up to 300 seconds, which covers a big OpenStreetMap search and a slow site audit.

## What you get

**Lead types**, best prospects first:

| Lead type | Meaning | Lead score |
|---|---|---|
| No website | Nothing found, not even by guessing likely domain names | 95 |
| Broken | Site down, error page, parked or "under construction" | 92 |
| Social only | Only a Facebook, Instagram, Pages Jaunes or booking-platform page | 90 |
| Vibe coded | Quick AI-builder site (Lovable, Bolt, v0, free subdomain, placeholder text…) | 100 − quality + 15 |
| Outdated / Weak / Good | Graded site, by quality | 100 − quality |

Businesses created in the last 18 months (from the company register) get +5 and a "New" tag.

**Grade (A–F)** combines your five criteria:

| Criterion | Weight | How it is measured |
|---|---|---|
| Type | 25% | Site builder (Wix, Jimdo, Webnode…), CMS, e-commerce, AI builder, custom, or obsolete (Flash, frames). |
| Last update | 20% | Footer ©, dated posts, `Last-Modified`, sitemap `lastmod`, last change seen by the Wayback Machine. Old WordPress or jQuery lowers it. |
| Lighthouse | 25% | Google PageSpeed Insights on mobile: performance (counts double), SEO, accessibility, best practices. |
| Modern | 15% | HTTPS, mobile viewport, no table layout, modern images, structured data, Open Graph, meta description, cookie consent if trackers. |
| Vibe coded | 15% | Free hosting subdomains, AI-builder fingerprints, empty JavaScript-only HTML, placeholder text, generic AI copy, stock shadcn look, emoji headings. Optional Claude second opinion. |

If a criterion can't be measured (for example the PageSpeed quota is used up), the others are reweighted.

**Per lead:** contact details, grade breakdown, "what to pitch" findings, notes, and a status
(new, to call, contacted, interested, meeting booked, won, not interested, do not contact).

**Pitch script:** a full-screen teleprompter with a 30-second opener, key points, answers to common objections,
a voicemail and a follow-up email. "Listen" reads the opener aloud with your browser's French voice.
With an Anthropic key, Claude writes it from the audit; without one, a built-in French template is used.

**Reach out (nothing is ever sent automatically):**
- Contact details are collected from each website (home, contact and legal pages): emails, phones, social links.
- "Email in Outlook" opens a ready-to-send email in Outlook.com (Hotmail); "Mail app", "SMS" and "Call" open your own apps.
  The text comes from the pitch (Claude or template) and links to the prospect's audit page.
- Opening one of them logs it, moves the lead to "Contacted" and sets a follow-up in 3 days (`FOLLOW_UP_DAYS`).

**Audit page for the prospect:** each lead gets a private, unguessable link (`/r/…`, no password, not indexed by Google)
showing their grade, what's wrong and what a good site brings, with your phone and email (`MY_PHONE`, `MY_EMAIL`).
When they open it, the lead shows "Opened your audit": the best moment to call. "Preview" doesn't count as a view.

**Pipeline:** the "Pipeline" button opens a board of every lead you're working (to call → contacted → interested →
meeting → won), with a "Follow up today" column. Drag cards to change status. Each lead keeps a history of what happened.

**Export CSV** sorts leads by score (opens in Excel or Google Sheets).

## Data sources

| Source | Cost | Default | Notes |
|---|---|---|---|
| OpenStreetMap (Nominatim + Overpass) | Free | On | Good coverage of shops and restaurants; website tags are often missing, so the app tries likely domains before calling a business "no website". |
| French company register (API Recherche d'Entreprises) | Free | "+ Company register" checkbox | Adds registered businesses missing from OSM, with SIREN and creation date. No contact details. |
| Google Places API (New) | Free monthly cap, then ~$35 per 1,000 | "+ Google" checkbox, only with a key | Best website and phone coverage. One query per category, up to 60 results each. |

## Keys

All optional.

- **PAGESPEED_API_KEY** (free, strongly recommended): without it Google blocks Lighthouse after a few sites.
  In Google Cloud Console, create a project, enable "PageSpeed Insights API", then Credentials → Create API key.
  The free quota is 25,000 checks a day.
- **ANTHROPIC_API_KEY**: better pitch scripts. Set `LLM_VIBE_CHECK=1` to also ask Claude about borderline "vibe coded" sites.
  The default model is `claude-opus-5-5`; a pitch costs a cent or two.
- **GOOGLE_PLACES_API_KEY**: needs a Google Cloud billing account. Watch the free monthly caps.
- **MY_NAME, MY_CITY, MY_PHONE, MY_EMAIL, MY_OFFER**: fill your details into the scripts and the audit page.
- **MY_PORTFOLIO, MY_SIRET**: added to every email signature, the SMS and the audit page. Set them in Vercel, not in the repo.
- **Emails with the audit**: each email carries a short audit summary, your portfolio and SIRET, and an image of the audit card (drawn in your browser, served from the private audit link). Click *Copy email with image*, open *Email in Outlook*, and paste into the message.
- **SMTP_PASSWORD** (+ `MY_EMAIL`): send emails from your own address straight from the app. Each lead gets an editable email and a Send button that asks for confirmation; nothing is ever sent automatically. A copy goes to your own inbox (`SMTP_BCC_SELF=0` turns it off). Defaults fit an OVH MX Plan mailbox (`ssl0.ovh.net`, port 465). Set `SMTP_HOST`/`SMTP_PORT` for another provider (OVH Email Pro: `pro1.mail.ovh.net` port 587; Exchange: `ex5.mail.ovh.net` port 587). `SMTP_USER` defaults to `MY_EMAIL`.

## Rules for prospecting in France

- Emailing a business about something related to its activity is allowed without prior consent (B2B), but every
  message must say how to object. The template email ends with a "STOP" line.
- Sole traders are people: GDPR applies. Keep only what you need, and use the "Do not contact" status when
  someone objects. It wipes their email, phone and notes and removes them from exports.
- Check phone numbers against Bloctel before cold calling individuals.
- Respect the free services: OpenStreetMap asks for light use (one search at a time), the company register allows 7 requests per second.

## Development

```bash
npm test        # 23 tests with fake websites, fake Overpass and fake register API
npm run dev     # restart on file changes
```

Code map: `server.js` (API, password check and static files), `api/index.js` (Vercel entry), `lib/sources/` (OSM, Google, SIRENE), `lib/grader/` (one file per
criterion plus `guess.js` for domain guessing), `lib/pitch.js` and `lib/llm.js` (scripts), `web/` (UI, Leaflet map).
Data is stored in `data/leads.json` locally, or in Redis (Upstash) when `KV_REST_API_URL` and `KV_REST_API_TOKEN` are set.

## Ideas for next versions

- Voice pitch in your own voice (ElevenLabs voice clone) to send as an audio message.
- Before/after mockup of their homepage.
- Google Business Profile reviews and photos count as extra signals.
