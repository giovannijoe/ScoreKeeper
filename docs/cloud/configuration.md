# Public configuration and secrets (v0.9.0)

Rule: **the app and the repository hold public values only.** Row Level Security protects the data;
nothing the app ships is secret. Every secret lives in exactly one dashboard or password manager and is
entered there by the owner (Giovanni). Cowork never sees, stores or types a credential.

| Item | Public? | Where it lives | Who enters it |
|---|---|---|---|
| Supabase project URL (`VITE_SK_CLOUD_URL`) | Public | `.env.development` / `.env.production` (Milestone 5) | Cowork commits it once you send the URL (not secret) |
| Supabase publishable key (`VITE_SK_CLOUD_KEY`, `sb_publishable_…`) | Public | Same files | Same |
| Supabase secret keys (`sb_secret_…`), legacy `service_role` key | **Secret** | Not used by any component. Never copied anywhere. | Nobody |
| Database password and connection string | **Secret** | Supabase dashboard; the backup job's GitHub environment secret (Milestone 5) | You |
| Email sender password (Gmail app password, or Resend API key) | **Secret** | Supabase dashboard → Authentication → SMTP only | You |
| Cloudflare API token (deploy) | **Secret** | GitHub environment secret (Milestone 5) | You |
| Google Drive token for the off-GitHub backup copy | **Secret** | GitHub environment secret (Milestone 5) | You |
| Backup encryption | Public key in the repository; **private key offline** (password manager plus a printed copy) | Your Mac | You |

With neither value set (as in every build until Milestone 5), the app is exactly v0.8.1 and makes no network
request (`src/sync/cloud.ts`). It also refuses a plain-HTTP address (other than a local test server) and any
`sb_secret_` key.

Guards:

- `.gitignore` ignores every `.env.*` file except `.env.example`, and `supabase/.gitignore` ignores local CLI files.
- `scripts/check-no-secrets.mjs` runs in CI on every push and fails on a Supabase secret key, a
  service-role token, a connection string with a password, a Resend key, an age private key or a PEM
  private key, in any tracked file or in the production build.
- The database grants `service_role` nothing, so a leaked secret key could not read or write these tables
  through the data API. It would still allow Auth administration (creating or deleting accounts), which
  is why no component holds one.

## Email codes: Gmail now, Resend as a fallback, no app change

Sign-in sends a 6-digit code by email. The sender is a Supabase setting (custom SMTP), not app code:

| | Gmail (approved for development and the small pilot) | Resend Free (fallback) |
|---|---|---|
| Cost | US$0 | US$0 for the service; needs a domain you own (about US$11 a year, **needs your approval**) |
| Supabase SMTP settings | Host `smtp.gmail.com`, port 587, user = the ScoreKeeper Gmail address, password = its app password | Host `smtp.resend.com`, port 587, user `resend`, password = a Resend API key; sender on your verified domain |
| Daily limit | about 500 | 100 (3,000 a month) |

Switching is: change the five SMTP fields in the Supabase dashboard, then send yourself a test code. The app,
the email template and the database do not change.

**Launch gate (before the pilot):** real delivery is tested on the production project with the real sender:
a code reaches a Gmail inbox, an Outlook/Hotmail inbox and an iCloud inbox, arrives within 1 minute, is not
in spam, and signs in on an iPhone Home Screen app and a desktop browser. Result recorded in the Milestone 5
report.
