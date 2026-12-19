# Team sharing: cloud setup

Conversion Studio works fully in the browser without any of this. Setting up a cloud project adds
accounts, shared projects, comments and report links. It runs on the **Supabase Free** plan.

What the cloud stores: project names and members, the project's objects as small JSON documents
(audited pages as summaries: scores, findings and a small first-screen preview), decisions,
experiments, imported page-traffic data, comments, and published reports. Captures made with the
Reader extension never leave the browser that made them; a hosted capture (section 4) is stored
for the person who asked for it until their browser downloads it, at most 7 days. Every table has row-level security: people only
see the projects they are members of; anonymous visitors can only open a report link.

## 1. Create the project (5 minutes)

1. Sign up at [supabase.com](https://supabase.com) and create a project on the Free plan. Choose a
   region near your users and keep the database password somewhere safe (the app never needs it).
   Under *Data access*, keep the Data API on, turn **off** “Grant API access to new tables
   automatically” and turn **on** “Enable RLS on new tables”: the script grants exactly what the app needs.
2. Open **SQL Editor → New query**, paste all of [`migrations/0001_init.sql`](migrations/0001_init.sql)
   and run it. It can be run again safely.
3. Open **Authentication → URL Configuration**:
   - **Site URL**: where the app runs, e.g. `https://goranlevacic-app.github.io/conversion-studio/`
   - **Redirect URLs**: add the same address (and `http://localhost:5173/` if you develop locally).
4. Open **Project Settings → API** (or **API Keys**) and copy the **Project URL** and the **anon** or
   **publishable** key. Never use the `service_role` or secret key in the app; the app refuses it.

## 2. Email: needed before inviting anyone

Sign-in is by email link (no passwords). Supabase's built-in email service is for testing only:
it sends **2 emails per hour** and only to members of your Supabase organisation. Before inviting a
team, add your own SMTP provider in **Authentication → Emails → SMTP Settings** (Resend, Brevo,
Postmark and Amazon SES all have free or cheap tiers), then raise the email rate limit under
**Authentication → Rate Limits** (30 per hour by default with custom SMTP).

Optional, with custom SMTP: in **Authentication → Emails → Magic Link**, add the code to the email
so people can sign in on a device other than the one that asked for the link:

```html
<p>Your sign-in code is <strong>{{ .Token }}</strong></p>
```

(New Free projects on the built-in email service can't edit templates since June 2026; the link
alone still works.)

## 3. Connect the app

**For everyone using your deployed copy** (GitHub Pages): in the repository, **Settings → Secrets
and variables → Actions → Variables**, add `SUPABASE_URL` and `SUPABASE_ANON_KEY`, then re-run the
deploy. The values are public by design: the anon key only allows what row-level security allows.

**Just for yourself**: in the app, project menu → **Share with your team → Use your own Supabase
project**, and paste the URL and key. They are stored in that browser only.

## 4. Hosted capture: capturing without the extension (optional)

Lets signed-in people capture a page from a phone, Safari, Firefox or any browser without the Reader
extension. The page is opened by the published Reader extension in Chromium on a GitHub Actions
runner, so the result is the same capture the extension makes: screenshots at each size, measurements,
the keyboard pass, element states and the editable copy for the canvas. A capture takes 1–3 minutes
and runs within GitHub's free Actions minutes for public repositories.

How it fits together:

```
app ──(signed in)──▶ capture-start function ──▶ cs_capture_request()  checks address, sizes, limits; records the job
                          │
                          └──▶ GitHub: run "Hosted capture" with the job id only
runner: claim (reads the address with the service key) → render (no secrets; sandboxed Chromium)
        → finish (uploads to the private bucket <user>/<job>.json.gz, marks the job done)
app ◀── polls its job, downloads the result once, then deletes it
```

Setup (about 10 minutes; all secrets are entered by you, never by the app):

1. **Database.** In **SQL Editor**, run [`migrations/0002_capture_jobs.sql`](migrations/0002_capture_jobs.sql)
   (after `0001_init.sql`). It adds the `capture_jobs` table, the private `captures` bucket and the limits.
2. **GitHub token for starting runs.** On GitHub: **Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token**. Repository access: *Only select repositories* →
   `conversion-studio`. Permissions: **Actions: Read and write** (nothing else). Pick an expiry and
   note it: hosted capture stops when the token expires.
3. **Function settings.** In Supabase: **Edge Functions → Secrets**, add `GH_TOKEN` (the token from
   step 2) and `GH_REPO` = `goranlevacic-app/conversion-studio`.
4. **Deploy the function.** Either with the Supabase CLI from the repository folder:
   `supabase functions deploy capture-start --project-ref <your project ref>`, or in the dashboard:
   **Edge Functions → Deploy a new function → Via editor**, name it `capture-start`, and add the two
   files [`functions/capture-start/index.ts`](functions/capture-start/index.ts) and
   [`functions/capture-start/handler.ts`](functions/capture-start/handler.ts). Keep **Verify JWT** on.
5. **Runner settings.** In the GitHub repository: **Settings → Secrets and variables → Actions →
   Secrets**, add `SUPABASE_URL` (the project URL) and `SUPABASE_SERVICE_ROLE_KEY` (the `service_role`
   key, or a secret key `sb_secret_…`). Only the workflow's *claim* and *finish* steps receive it; the
   step that opens the page has no secrets.
6. **Try it.** In the app, sign in, open **Page audits**, choose **Hosted browser** and capture a page.
   The run appears under **Actions → Hosted capture** in the repository.

Privacy and safety:

- The page address is stored in `capture_jobs`, readable only by the person who asked. GitHub receives
  only the job id; the address is masked in the run log (logs of public repositories are public).
- Only public websites: addresses on private networks (localhost, 10.x, 192.168.x, 169.254.x and
  similar) are refused by the database.
- The page is rendered in a fresh browser with no cookies or sign-ins. Cookie banners are closed with
  "reject" or "necessary only" when such a button exists, never "accept"; the capture says which.
- Results are deleted by the app right after download; the workflow deletes anything older than 7 days
  and marks jobs stuck for 30 minutes as failed.

## 5. Monitor alerts by email (optional)

Without this, a monitored page that gets worse shows a badge in the app and, if allowed, a browser
notification. With it, signed-in users can tick **Email me when it gets worse** on a monitor.

1. Run `migrations/0003_monitor_alerts.sql` in the SQL editor (safe to re-run).
2. Deploy the function: `supabase functions deploy monitor-alert`, or paste `functions/monitor-alert/handler.ts`
   and `index.ts` into **Edge Functions → Deploy a new function** named `monitor-alert`.
3. In **Edge Functions → Secrets**, add `BREVO_API_KEY` (Brevo → SMTP & API → API keys) and `ALERT_FROM`,
   a sender address verified in Brevo. Optional: `ALERT_FROM_NAME`.

What it does and doesn't do:

- The email goes only to the signed-in caller's own address, read from their session; a request can't
  name a recipient. Plain text, at most 20 per user in 24 hours (`cs_alert_allowed()`).
- Monitors run in the browser that owns them while the app is open there, so the email is sent when a
  run in that browser finds a regression. Nothing runs, and nothing is emailed, while the app is closed.
- The app checks the function with `{ "ping": true }` and offers the option only when it answers that
  it is set up.

## Limits that protect the Free plan

Set in `cs_limits()` in the migration (edit and re-run to change):

| Limit | Value |
|---|---|
| Projects per account | 20 |
| People per project | 25 |
| Objects per project | 3,000 |
| Size of one object | 300 KB |
| Comment length | 4,000 characters |
| Published report size | 2 MB |
| Reports per project | 20 |
| Hosted captures per person per day | 20 (`cs_capture_limits()`) |
| Hosted captures in progress per person | 2 |
| Sizes per hosted capture | 6 |

Free projects pause after a week without activity; opening the app and syncing counts as activity.
Database 0.5 GB. File storage (1 GB on Free) is only used by hosted captures, briefly.

## Testing the schema

`supabase/test/rls.test.ts` runs the migration on a real Postgres with a small stand-in for
Supabase's `auth` schema (`test/auth-shim.sql`) and checks every rule: privacy between projects,
invites, roles (owner, editor, viewer), comments, size limits, the last owner, report links, and
hosted capture jobs (who can read them, private addresses refused, the limits, private results).

```sh
CS_PG=postgres://postgres:postgres@localhost/postgres npm run test:db
```

CI runs it on every push against Postgres 16.

## Usage counts and the weekly summary (optional)

1. Run [`migrations/0004_usage_events.sql`](migrations/0004_usage_events.sql) in the SQL editor (safe to re-run). Browsers that opt in can then add rows; nobody can read them through the API. Read `select * from usage_summary;` and `select * from usage_weekly;` in the SQL editor.
2. Redeploy the `monitor-alert` function (same secrets as before) so it can also send the weekly summary (`kind: "digest"`).

## Instant review without an account (optional)

1. Run [`migrations/0005_guest_capture.sql`](migrations/0005_guest_capture.sql) (after 0002; safe to re-run). It gives guest sessions their own, much lower capture limits; change the daily total for all guests in `cs_guest_daily_cap()` (150).
2. In the dashboard: Authentication → Sign In / Providers → turn on **Allow anonymous sign-ins**. Guest sessions are limited by Supabase's per-address rate limit for anonymous sign-ins (30 an hour by default; lower it under Authentication → Rate Limits) and by the database caps above. The migration also keeps guests out of every shared table. Don't turn on Supabase's CAPTCHA protection yet: the app doesn't send a CAPTCHA token, so email sign-in would stop working too.
3. Hosted capture (the `capture-start` function and its GitHub workflow) must already be set up. Without step 2 the app says that reviews without an account aren't switched on, and offers sign-in and the extension as before.
