# Dr. Mohamed Maghraby — booking and clinic management

Patient booking site and staff dashboard for Dr. Mohamed Maghraby's neurology and psychiatry clinics (Mohandessin, Fifth Settlement, online). Arabic first (RTL), English second.

- **Stack:** Next.js 16 (App Router, TypeScript) · Neon Postgres · Drizzle ORM · Tailwind CSS v4 · next-intl · Motion · Zod · Vitest · Playwright. Deployed on Vercel.
- **Docs:** [`docs/ADMIN_GUIDE.ar.md`](docs/ADMIN_GUIDE.ar.md) (how staff use the dashboard, Arabic) · [`docs/PAYMOB_SETUP.md`](docs/PAYMOB_SETUP.md) (go-live payments) · [`docs/DECISIONS.md`](docs/DECISIONS.md) (choices and assumptions).

## Structure

```
src/
  app/[locale]/(site)/      public pages, booking wizard (/book), patient account (/account), payment pages
  app/[locale]/dashboard/   staff dashboard (login, setup, panel screens)
  app/api/                  v1 REST API, payment webhooks, private files, calendar file, CSV exports, daily cron
  app/actions/              server actions (thin: validate with Zod, check permissions, call services)
  server/services/          ALL business logic (bookings, schedule, payments, documents, patients, admin, reports)
  server/providers/         swappable integrations: PaymentProvider (mock, paymob), EmailProvider (log, resend),
                            SmsProvider (none), StorageProvider (Vercel Blob private, Postgres)
  server/auth/              accounts, sessions, codes, TOTP, permissions
  server/db/                Drizzle schema, migrations runner, idempotent seed
drizzle/                    versioned SQL migrations
tests/unit/                 Vitest logic tests (real Postgres)
tests/e2e/                  Playwright end-to-end tests (mobile viewport, Arabic)
```

The web UI and `/api/v1` both call `src/server/services`, so native iOS/Android apps can be added later without rewriting logic.

## Local setup

```bash
npm install
cp .env.example .env.local       # fill DATABASE_URL, AUTH_SECRET, SEED_* …
npm run db:migrate               # apply migrations
npm run db:seed                  # idempotent: branches, prices, schedule, roles, permissions, content, staff users
npm run dev
```

Any Postgres 15+ works locally. With `EMAIL_PROVIDER=log` (default) no email is sent: messages go to Dashboard → Email outbox, and outside production verification codes are also shown on screen. For a trial run on Vercel before email is set up, add `SHOW_DEV_CODES=true` so codes and invite links appear on screen; remove it before real patients use the site. Invite links are always hidden in the outbox.

### Tests

```bash
# unit/logic tests (use a separate database)
TEST_DATABASE_URL=postgres://… npm test
# end-to-end (against a running server: npm run build && npm start)
npm run e2e -- --trace off
```

## Deploy (Vercel + Neon)

1. **Vercel project** linked to this GitHub repository (`main` = production; other branches get preview deployments). Region: Frankfurt (`fra1`, set in `vercel.json`).
2. **Neon**: Vercel → Project → Storage → *Create database* → Neon, region **Frankfurt (eu-central-1)**. This injects `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct). Enable *preview branches* in the integration so previews get their own database branch.
3. **Blob (optional but recommended)**: Storage → Create → Blob (private). Injects `BLOB_READ_WRITE_TOKEN`; uploads then go to the private store instead of Postgres.
4. **Environment variables** (Settings → Environment Variables), see `.env.example`:

   | Variable | Value now |
   | --- | --- |
   | `APP_URL` | the Vercel URL (later the custom domain) |
   | `AUTH_SECRET`, `CRON_SECRET` | long random strings |
   | `PAYMENT_PROVIDER` / `ALLOW_MOCK_PAYMENTS` | `mock` / `true` |
   | `EMAIL_PROVIDER` | `log` |
   | `STAFF_2FA_REQUIRED` | `false` during the trial, `true` at handover |
   | `PHONE_VERIFICATION_ENABLED` | `false` |
   | `SEED_OWNER_EMAIL`, `SEED_BOOKING_EMAIL`, `SEED_CONFIRMATION_EMAIL`, `SEED_INITIAL_PASSWORD` | staff accounts (never commit the password) |

5. **Build**: `npm run build` runs migrations and the idempotent seed (`scripts/vercel-prebuild.mjs`) before `next build`, using the direct connection.
6. The daily cron (`/api/cron/daily`, 05:00 UTC) marks expired holds, cleans sessions/codes and emails next-day reminders. Correctness never depends on it.

### Backups / point-in-time restore

Neon keeps a history window (point-in-time restore). To restore: Neon console → project → *Branches* → *Restore* → pick a timestamp (restore to a new branch first, check it, then promote). Increase the history window on paid plans for medical data.

### Custom domain later

1. Vercel → Project → Settings → Domains → add the domain and follow the DNS steps.
2. Set `APP_URL=https://your-domain` and redeploy.
3. Email: verify the domain in Resend (DNS records), then set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM="Dr. Mohamed Maghraby <no-reply@your-domain>"`.
4. Paymob: update both callback URLs to the new domain (see `docs/PAYMOB_SETUP.md`).

## SEO checklist for the owner

- Add the site to **Google Search Console** (both `/` and `/en` are covered by one property) and submit `/sitemap.xml`.
- Create a **Google Business Profile** for each physical branch, using exactly the same name, address and phone as the branch pages.
- Add the doctor's real portrait as `public/brand/doctor-portrait.jpg` (and optionally `public/brand/logo.png`). Do not use the Facebook cover image (it carries another company's watermark).
- Replace the placeholder biography in Dashboard → Website content.
- `/llms.txt` and `robots.txt` (AI crawlers allowed on public pages) are generated from live data.

## Legal

The privacy policy, terms, disclaimer, telemedicine consent and cookie notice are drafts in Arabic and English, editable in the dashboard with versions. **Have a lawyer review them before launch**, in particular against Egypt's Personal Data Protection Law (Law 151 of 2020).

## Security notes

- Every server action, route and record read checks permissions on the server; patients can only access their own account's profiles, bookings, payments and documents (tests try to cross accounts).
- Sessions: random opaque tokens, only SHA-256 stored, httpOnly `SameSite=Lax` `Secure` cookies; staff idle timeout 60 min; lockout after 5 failed sign-ins.
- CSRF: server actions verify the `Origin` header; cookies are `SameSite=Lax`; webhook routes use signatures.
- Strict security headers and a CSP (`next.config.ts`). No third-party scripts or trackers.
- Booking codes are random (`MM-XXXX-XXXX`, 31⁸ space). No patient data in URLs or logs.
- Secrets live only in Vercel environment variables.
