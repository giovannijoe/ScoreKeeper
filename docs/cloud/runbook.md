# ScoreKeeper v0.9.0 operations runbook (US$0)

Everything here runs on free plans: Supabase Free, Cloudflare Pages Free, GitHub Free and Gmail. **No account has a payment
method, and nothing in this runbook changes a plan.** A paid upgrade happens only after the owner's explicit approval.

Secrets (database password, Gmail app password, Cloudflare token, the backup private key) are typed only into the service that needs
them: the Supabase dashboard, GitHub's secret settings (through `gh`, hidden), or a prompt on the owner's Mac. Never into code,
files in this repository, chat or email.

| Part | Where | Settings it needs |
|---|---|---|
| App | Cloudflare Pages: `<project>.pages.dev`, one project for development and one for production | Built by `deploy.yml` |
| Database and sign-in | Supabase Free: `scorekeeper-dev` and, for the pilot, `scorekeeper-prod` (2 active projects allowed) | S2 |
| Deploys, migrations, backups | GitHub Actions in this repository | S3 |
| Off-GitHub backup copies | The owner's Mac, into Google Drive (Google Drive for desktop) | S4 |

---

## Setup (once per project)

### S1. Tools on the Mac

```sh
brew install age libpq supabase/tap/supabase gh
brew link --force libpq          # puts psql on the PATH
gh auth status                   # signed in to GitHub
```

### S2. Supabase project settings (dashboard)

Do this for `scorekeeper-dev` first; repeat for `scorekeeper-prod` before the pilot, and for any project a backup is restored into.

1. **Authentication → Sign In / Providers → Email:** enabled. Allow new users to sign up: **on** (the sign-up hook in step 4 is
   what makes it invitation-only). Confirm email: on. Email OTP length **6**, expiry **600** seconds. Every other provider: off.
2. **Authentication → Emails → Templates:** in **Magic link** and in **Confirm signup**, put the code in the message, for example:
   subject `Your ScoreKeeper code`, body `<p>Your ScoreKeeper sign-in code is <strong>{{ .Token }}</strong>. It expires in 10 minutes.</p>`.
   The app asks for the 6 digits; it never uses the link.
3. **Authentication → Emails → SMTP settings** (custom SMTP): a dedicated ScoreKeeper Gmail account with 2-Step Verification and an
   **app password**. Host `smtp.gmail.com`, port `587`, username = that Gmail address, password = the app password, sender name
   `ScoreKeeper`. Fallback, with no app change: Resend (host `smtp.resend.com`, user `resend`, password = Resend API key) once a
   domain is approved.
4. **Authentication → Hooks → Before User Created:** Postgres function `private.hook_before_user_created`. (The function exists only
   after the first deploy has applied the migrations, so do this step after D1.)
5. **Authentication → URL Configuration:** Site URL `https://<pages-project>.pages.dev`.
6. **Authentication → Rate limits:** keep the defaults (with custom SMTP: 30 emails an hour). Raise only for an onboarding day.
7. **First owner / first App Admin (bootstrap, B-109):** every environment needs one App Admin before the in-app
   League Admin and App Admin screens can be used. Development bootstraps one automatically; production is always explicit.
   - **Development (D1, automatic):** after the migrations, `deploy.yml` applies `scripts/ops/bootstrap-dev-admin.sql`. It is
     idempotent and lets `diamond.scorekeeper@gmail.com` sign up while sign-up is invitation-only; once that account exists it sets
     `auth.users.raw_app_meta_data.is_app_admin = true` and upserts an active `public.league_admins` row (a new row gets the default
     quota of 5; a re-run keeps the existing quota and clears any revocation), then removes the allowlist row once the app_metadata
     admin flag is present. v0.9.6 team creation no longer reads `app_metadata.can_create_teams`; the allowlist only permits
     sign-up. **Never run this file for production.**
   - **Production (manual, own address, approval-gated):** D2 never runs that file. Only with Giovanni's separate explicit
     approval, in the production **SQL Editor**, run the equivalent for the production owner's own email (replace
     `<prod-admin email>`):
     `insert into private.signup_allowlist (email, note) values ('<prod-admin email>', 'owner') on conflict (email) do nothing;`
     After that account has signed in once, grant App Admin (v0.9.6 does not write `can_create_teams`):
     `update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"is_app_admin": true}'::jsonb where lower(btrim(email)) = '<prod-admin email>';`
     then insert the active League Admin row. The `on conflict` update reactivates a previous row and clears its revocation
     while preserving its quota and grant metadata:
     `insert into public.league_admins (user_id, active, team_quota, granted_by) select id, true, 5, null from auth.users where lower(btrim(email)) = '<prod-admin email>' on conflict (user_id) do update set active = true, revoked_at = null, revoked_by = null, updated_at = now();`
     then remove the allowlist source:
     `delete from private.signup_allowlist a where a.email = '<prod-admin email>' and exists (select 1 from auth.users u where lower(btrim(u.email)) = a.email and coalesce(u.raw_app_meta_data ->> 'is_app_admin', '') = 'true');`
     These statements are documentation for the approved bootstrap only; they are never run automatically and are not
     part of D2.
   Everyone else joins by invitation from the app.
   **League Admins (team creation, v0.9.6):** only an active League Admin creates teams; invited people join a team that
   already exists. `public.league_admins` is the only source: `private.is_team_admin` now answers from an active row.
   `app_metadata.can_create_teams` and `private.signup_allowlist` are no longer read for team creation (the allowlist only
   permits sign-up). In the app an App Admin approves requests and grants/revokes; those decisions are audited, and revocation
   keeps the row, its quota and the teams the account already owns. Manual equivalent (one statement, replace the address):
   `insert into public.league_admins (user_id, active, team_quota) select id, true, 5 from auth.users where lower(btrim(email)) = 'coach@example.com' on conflict (user_id) do update set active = true, revoked_at = null, revoked_by = null, updated_at = now();`
   To take it away manually:
   `update public.league_admins la set active = false, revoked_at = now(), updated_at = now() from auth.users u where u.id = la.user_id and lower(btrim(u.email)) = 'coach@example.com';`
   Teams the person already owns, and their members, are not affected. Who is a League Admin now:
   `select u.email, la.active, la.team_quota, la.revoked_at from public.league_admins la join auth.users u on u.id = la.user_id order by 1;`
8. **Connect → Session pooler:** this connection string (with the database password) is the `SK_DEV_DB_URL` / `SK_PROD_DB_URL`
   secret in S3. Use the session pooler, not the direct connection: GitHub's runners have no IPv6.

### S3. GitHub settings (the release kit's `sk setup` does this with `gh`, reading secrets without showing them)

| Name | Kind | Value |
|---|---|---|
| `SK_DEV_CLOUD_URL` | variable | `https://<dev-ref>.supabase.co` |
| `SK_DEV_CLOUD_KEY` | variable | the dev project's publishable key `sb_publishable_…` (Settings → API Keys) |
| `SK_DEV_PAGES_PROJECT` | variable | e.g. `scorekeeper-dev` (becomes `scorekeeper-dev.pages.dev` if that name is free) |
| `SK_DEV_DB_URL` | **secret** | the dev session-pooler connection string |
| `CLOUDFLARE_ACCOUNT_ID` | variable | Cloudflare dashboard → Account home → Account ID |
| `CLOUDFLARE_API_TOKEN` | **secret** | Cloudflare → My Profile → API Tokens → Create Custom Token: **Account · Cloudflare Pages · Edit**, your account only |
| `SK_BACKUP_AGE_RECIPIENTS` | variable | your backup **public** key `age1…` (S4) |
| `SK_PROD_CLOUD_URL`, `SK_PROD_CLOUD_KEY`, `SK_PROD_PAGES_PROJECT`, `SK_PROD_DB_URL` | as above | the production project, before the pilot |

### S4. The backup key (once)

```sh
age-keygen -o scorekeeper-backup-key.txt      # prints "Public key: age1…"
```

- The **public** key (`age1…`) goes into `SK_BACKUP_AGE_RECIPIENTS`. It can only encrypt.
- The **private** key file is the only way to read a backup. Store its contents in your password manager **and** print it; then
  delete the file. To restore, paste it back into a file for the duration of the restore.
- If it is ever lost, make a new key, replace the variable, and rely on new backups (and path B, the app's JSON backups) from then on.

---

## Deploying

| | How | Checks |
|---|---|---|
| **D1 development** | push a commit to `deploy/development` (kit: `sk deploy-dev`) | unit tests; build with the dev project's public settings; secrets guard; the commit's migrations applied to dev; development App Admin bootstrap (`diamond.scorekeeper@gmail.com`); upload; live check of HTTPS, headers and the app |
| **D2 production** | push the tip of `main`, tagged `v<version>`, to `deploy/production` (kit: `sk deploy-prod`, after typing `Deploy v<version> to production`) | the same, and the workflow refuses anything that is not the tagged tip of `main`; no App Admin bootstrap (S2 step 7) |

**App Admin bootstrap is development-only.** D1 applies `scripts/ops/bootstrap-dev-admin.sql` after migrations. D2 never runs
it: production's first App Admin is created by the explicit SQL in S2 step 7.

**Rolling back the app:** Cloudflare dashboard → Workers & Pages → the project → Deployments → an earlier deployment → **Rollback**.
(The deploy workflow itself only ever deploys the tagged tip of `main` to production.) A deploy never rolls the database back:
migrations only move forward; see B2.

---

## Backups and recovery

| Path | What | Where |
|---|---|---|
| **A. Encrypted database backup** | Users and identities, teams, members, invitations, rosters, presets, league profiles, games and every play. Restore-tested on every run. | GitHub artifacts (14 days; Sunday's 90 days) **and** your Google Drive (`scripts/ops/pull-backups.sh`) |
| **B. The app's own backups** | Every game as one JSON file (More → Export → Back up every game), per device | The device; optional Google Drive |
| Google Sheets (optional) | Statistics from the CSV exports | **Not a recovery source**: totals cannot rebuild games |

**Every backup run** (`backup.yml`, nightly for production, on demand for either): dump through the session pooler → keep only
what a restore needs (no sessions or tokens) → replay every game with the app's engine and check its hash chain → restore into a
throw-away local Supabase stack → compare every table → sign in as restored users (same user ids, only their teams, all their games,
no access to other teams) → encrypt with your public key → prove the encrypted file decrypts → keep it, labelled `verified` or
`UNVERIFIED`. A failed check fails the run, and GitHub emails you. CI's `backup` job runs the same path on every push.

**Durable copy outside GitHub (weekly in season, and whenever Supabase emails about a pause):**

```sh
cd "<your ScoreKeeper folder>" && scripts/ops/pull-backups.sh
```

It copies every new encrypted backup (checksum checked) into `Google Drive/My Drive/ScoreKeeper backups` and warns if the newest
production backup is more than 8 days old. Nothing is decrypted.

| # | Situation | Steps | What can be lost |
|---|---|---|---|
| B1 | Project paused | Below ("When Supabase Free pauses") | Nothing |
| B2 | Bad data or a bad migration in production | Restore the latest verified backup into a **new** project (B3, steps 1–4) and check it there. Then, with your approval, point production at it (B3, step 5). Devices re-send what they still hold. | Changes since that backup that no device still holds |
| B3 | Production project or account lost | 1. New Free project (pause `dev` first if two are active). 2. S2 steps 1–3, 5 and 8 (the connection string). 3. `scripts/ops/recovery-drill.sh <backup>.tar.gz.age <key file>`: applies the backup commit's migrations, loads the data, compares every table and game, and has you sign in with an emailed code. 4. S2 steps 4 and 6. 5. Update `SK_PROD_CLOUD_URL`, `SK_PROD_CLOUD_KEY`, `SK_PROD_DB_URL`; deploy (D2). 6. Teammates sign in again; their user ids are unchanged, so their teams and roles are too. | Changes since the backup; devices fill the gap ("cloud restored to an earlier point" conflict: **Re-send from this device**) |
| B4 | No usable database backup (key lost, file damaged) | New project (S2); owners sign in, put their teams in the cloud again and re-invite members; games come back on a device from the app's JSON backups (path B) and stay on that device | Cloud copies of games not in any device's backup |
| B5 | Phone lost | Sign in on a new device; everything Cloud Saved downloads | Plays not yet uploaded from the lost phone |

**Recovery drill (before the pilot, then once a season):** create a temporary Free project `scorekeeper-drill`, do S2 steps 1–2
(the built-in email sender is enough for your own address), run `scripts/ops/recovery-drill.sh` on the newest backup, and record
the result. Then delete the drill project. It needs no change to GitHub or the app.

---

## Troubleshooting a game (scoring stuck on Local Saved, two devices disagree)
1. **On each phone:** Account & sync → **Sync details for troubleshooting** → **Copy report**, and paste both into one message. The
   **Why** line says what stops the upload. The usual ones: a **Conflict** (plays made after another device took over scoring: nothing
   is lost, choose **Download my version** first, then **Keep my game** or **Use the cloud game**), **another device is the scorer**
   (take over or claim first), or a **downloaded copy** (this phone follows a game scored elsewhere and never uploads it; "Saved on this
   device" in the status strip is then expected).
2. **What the cloud holds:** Supabase dashboard → the development project → **SQL Editor** → New query. Paste
   `scripts/ops/game-diagnostics.sql`, put the game id from the report (or its first characters) between the quotes on the line
   marked `<<<`, and press **Run**. Empty quotes list the 10 most recently changed games with their ids. It is one read-only
   SELECT: the game's status and score, plays in the cloud, who is scoring, which device sent which plays, every claim, hand-off
   and take-over, the scheduled game it started from, and app errors around it. Device and account ids match the reports' 8 characters.
3. Do not choose **Use the cloud game** or **Discard** on a phone until the reports show which one holds plays the cloud lacks.
---

## When Supabase Free pauses

Supabase pauses a Free project after about a week with too little activity, and emails a warning first.

- **Keeps working:** scoring, undo, every game and statistic on the device, JSON backups and CSV exports. Plays show **Local Saved**.
  Nobody is signed out because the cloud cannot be reached.
- **Waits:** uploads retry every few minutes while the app is open; teammates' changes arrive after the project is back.
- **Stops:** new sign-ins (no code can be sent), new devices, invitations, take-overs, and the backup job (its failure email doubles
  as a pause alarm).

Recovery: 1. Warning email: open the project in the dashboard. 2. Paused: Dashboard → project → **Resume project**. 3. Then run the
backup workflow once (Actions → Database backup → Run workflow, or `sk backup-dev`) and `pull-backups.sh`. 4. Tell teammates to open
the app online; Local Saved plays upload on their own. A paused project can be resumed from the dashboard for a long time (Supabase
currently documents 1 year); after that, B3.

---

## M1. Monthly 10-minute check

1. Supabase SQL Editor: `select * from private.ops_usage();` (database size and % of 500 MB, users, active users, teams, games,
   plays, pending invitations, error reports). **Above 70% of the database size, ask about options before anything else.**
2. Supabase → Usage: egress against 5 GB.
3. GitHub → Settings → Billing: Actions minutes and artifact storage (500 MB).
4. Gmail sent folder of the ScoreKeeper account: the busiest day's number of codes (about 500 a day is Gmail's limit).
5. `pull-backups.sh`: the newest production backup is `verified` and less than 8 days old.
6. The date of the last recovery drill (once a season).
7. Error reports: `select at, app_version, kind, message from public.client_error_reports order by id desc limit 20;`

No threshold ever triggers anything paid: each is a prompt for a conversation.

---

## Launch gate: real email delivery (before the pilot)

With the production project and the real Gmail sender, request a code to a Gmail, an Outlook/Hotmail and an iCloud address. Each
must arrive within 1 minute, not in spam, and sign in: once in the iPhone Home Screen app and once in a desktop browser. Record the
result in the release report. If Gmail refuses or delays sending, switch to Resend (S2 step 3, with your approval for a domain).
