# Team sharing: cloud setup

Conversion Studio works fully in the browser without any of this. Setting up a cloud project adds
accounts, shared projects, comments and report links. It runs on the **Supabase Free** plan.

What the cloud stores: project names and members, the project's objects as small JSON documents
(audited pages as summaries: scores, findings and a small first-screen preview), decisions,
experiments, imported page-traffic data, comments, and published reports. Full screenshots and
captures never leave the browser that made them. Every table has row-level security: people only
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

Free projects pause after a week without activity; opening the app and syncing counts as activity.
Database 0.5 GB, file storage is not used.

## Testing the schema

`supabase/test/rls.test.ts` runs the migration on a real Postgres with a small stand-in for
Supabase's `auth` schema (`test/auth-shim.sql`) and checks every rule: privacy between projects,
invites, roles (owner, editor, viewer), comments, size limits, the last owner, report links.

```sh
CS_PG=postgres://postgres:postgres@localhost/postgres npm run test:db
```

CI runs it on every push against Postgres 16.
