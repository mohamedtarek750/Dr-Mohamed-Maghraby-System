# Decisions log

Choices made during the build where the specification left room, or where a library did not fit. Each is reversible.

## Stack

| Topic | Decision | Why |
| --- | --- | --- |
| Next.js | 16 (App Router). The request interceptor is `src/proxy.ts` (Next 16 renamed `middleware` to `proxy`). | Current stable. |
| Auth | **Own implementation** instead of Better Auth: scrypt password hashes, opaque session tokens (SHA-256 stored), httpOnly `SameSite=Lax` cookies, email OTP codes, TOTP via `otplib`, hashed backup codes. Code in `src/server/auth/core.ts`. | The spec needs two separate account kinds (patients and staff) with different password rules, idle timeouts (60 min for staff), forced first-password change, a `STAFF_2FA_REQUIRED` switch, one-time 2FA prompt at sign-up, and account lockout. Implementing these on top of Better Auth's plugin model was more code and more risk than a small, fully tested module. The spec allowed this fallback. |
| DB driver | `postgres` (postgres.js) through Drizzle, `prepare: false`. | Works with Neon's pooled connection string and with plain Postgres locally, supports `SELECT … FOR UPDATE` transactions. |
| UI kit | Tailwind CSS v4 with a small set of hand-written components in the shadcn/ui style (`.btn`, `.input`, `.card`, form `Field`, `Alert`). | Fewer dependencies; every component is RTL-safe and uses logical properties. |
| i18n | `next-intl` handles locales and routing (Arabic at `/`, English at `/en`). Long, page-specific texts use an inline `L(locale, ar, en)` helper so both languages sit side by side and stay equivalent. Error messages and navigation live in `src/messages/*.json`. | Keeps Arabic and English edits in one place per screen. |
| File storage | `StorageProvider` with two implementations: private **Vercel Blob** (used automatically when `BLOB_READ_WRITE_TOKEN` exists) and a **Postgres** fallback. Files are only ever served by `/api/files/[id]` with a 5-minute HMAC-signed token **and** a signed-in session. | The site works even before a Blob store is added. No public file URLs exist. |
| Images | Uploaded images are validated by content (`file-type`), auto-rotated and re-encoded to JPEG with `sharp`, which drops EXIF/GPS metadata. PDFs are stored as-is after content-type sniffing. | Spec: strip metadata, check type by content. |
| Rate limiting | Fixed-window counters in the `rate_limits` table. Account lock for 15 min after 5 failed sign-ins. | No extra service. |

## Booking logic

- **Seat counting** is computed at read time from timestamps (`hold_expires_at`, `pending_hold_expires_at`), so the system is correct with no background job. The daily cron only marks expired holds (for display) and sends emails.
- **Sessions** (one row per branch / date / period) are materialised lazily from weekly templates and exceptions whenever availability is read (`ensureSessions`, idempotent with a unique index).
- **Capacity race:** every seat-taking write locks the session row with `SELECT … FOR UPDATE` inside a transaction, then counts. Tested with 20 parallel requests for the last seat.
- **Patient reschedule with a higher price:** the target seat is held via `pending_session_id` / `pending_hold_expires_at` on the same booking; a `difference` payment is created; only when the webhook confirms success is the booking moved, in one transaction. A failed or expired payment leaves the booking untouched.
- **Payment succeeded after hold expired:** confirm if a seat is still free, otherwise status `needs_resolution`, a dashboard alert and an automatic refund request.
- **Email verification** is required before a seat hold can be created (so before any booking can be confirmed). Browsing needs no account.
- **Kiosk payment:** hold length defaults to 24 h (Paymob kiosk references usually last longer), always capped at the booking-close time.
- **Staff reschedule** moves at no charge regardless of price difference (the difference, if any, is recorded in the booking timeline for the owner to settle). Patients always go through the difference payment.
- **Manual transfer receipts uploaded by staff from "New booking"** are stored as files attached to the payment (`payments.receipt_file_id`).
- **Online places (agreed with the clinic):** each online day has a regular place (patients living in Egypt), a shared place (urgent patients in Egypt, Egyptians abroad, non-Egyptians) and emergencies recorded by staff. Patients abroad take the shared place first; the regular place opens to them only if it is still free 48 hours before the period (`onlineRules.abroadRegularOpenHours`, 0 = never), so two patients abroad can share a day when no one in Egypt booked it. The daily cron emails people waiting for today and tomorrow when this opens a place for them.
- **Online prices for patients abroad (agreed with the clinic):** one price whichever place they take: 6,000 (Egyptian) / 11,000 (non-Egyptian) when the appointment is 7 days or fewer after the day they book (`onlineRules.abroadSoonPriceDays`, 0 = never), otherwise 5,000 / 10,000. The booking screen says when the near-date price applies and what a later date costs. Patients in Egypt are unchanged (3,000 regular, 4,000 urgent).

## Payments

- Mock and Paymob share one code path: `startGatewayPayment` → provider checkout → signed server-to-server callback → `processGatewayResult` (idempotent, amount and currency checked).
- The mock checkout calls our own `/api/webhooks/mock` with an HMAC signature, exactly like a gateway would. If the server cannot reach itself, it falls back to the same function directly.
- Paymob integration uses the Unified Checkout / Intention API (`POST /v1/intention/`, redirect to `/unifiedcheckout/`), transaction-processed callback with SHA-512 HMAC over the documented field list, and the refund endpoint `POST /api/acceptance/void_refund/refund`. **The HMAC field order and endpoints were written from Paymob's documentation as known at build time and could not be checked against a live account.** Run the low-value live test in `docs/PAYMOB_SETUP.md` before launch.
- Payment method list: cards (Visa, Mastercard, Meeza), mobile wallets (Vodafone Cash, Orange Cash, e& money, WE Pay — one integration), Apple Pay, Google Pay, valU, Sympl, Souhoola, Halan, Aman, Forsa, Contact, Premium, TRU, MOGO, bank installments, kiosk. Confirm availability on the clinic's Paymob account; each is hidden until its integration ID env var is set.

## Rest weeks, schedule changes, transfer limits (December 2026)

- **Rest weeks are date arithmetic, read at request time.** `restCycle` setting: on/off, working weeks, rest weeks, anchor Saturday, single-week moves and skips, separate closed dates, and a `past` list so a new anchor only changes dates from the day it is saved (`src/server/lib/rest-cycle.ts`). No background job.
- **A rest day is indistinguishable from a full day for patients.** No real periods are generated on rest days; the public availability returns the weekday's usual periods with state `full` (or `closed` near the cutoff) and deterministic UUID-shaped ids. Holding, rescheduling into, or waiting-listing such a period answers like a full one (`period_full`). Error texts shipped to the browser never say rest, leave or vacation; the dashboard says «أسبوع راحة». The only way in is a one-off period (`schedule.manage_exceptions`).
- **Changing a period with bookings:** a time change moves bookings with the period and gives each one free move or full-refund cancel until the period starts (`bookings.free_change_until`); removing a period or closing a date is refused with the list until each booking is moved or cancelled with a full refund; lowering capacity below bookings keeps them, stops new ones and warns; template edits take an effective-from date (`schedule_templates.valid_from/valid_to`) and booked dates can be left unchanged (exception kind `keep`). Every affected booking goes on the «يجب الإبلاغ» list (`schedule_notices`) until marked informed by someone with `bookings.set_call_status`.
- **Manual transfer for patients' own bookings:** 20-minute receipt window (`receipt_due_at`); once the receipt and reference arrive the booking is under review and its hold is set to 9999-12-31 so every seat count keeps the place without special cases; the Owner is alerted after 120 contact-hour minutes; at most 3 transfer places per period (staff holds count too); 2 missed windows switch transfer off for the account (counted at read time since `users.transfer_reset_at`). Staff confirm with the reference and amount. Staff WhatsApp bookings are exempt.
- **Joining a day's periods into one** (`mergePeriods`, `schedule.manage_exceptions`): on one date, two or more upcoming periods become one one-off period (exception kind `extra`, reason `merged`). Its places must cover everyone booked (`merge_capacity_short`) and it may not run into another period that day (`period_overlap`). Every confirmed booking and active hold moves to it with the same rights as a time change (free move or full-refund cancel until it starts, «يجب الإبلاغ», e-mail, staff alert); people waiting for a place follow it. Weekly periods merged away are left out on that date only by exception kind `removed` (with `template_id`), which follows the template when an edit splits it; a one-off source period loses its exception. When the new period starts at the same time as one of the old ones, that row is reused (one period per start time).
- **Online days:** Sunday and Tuesday 20:30–22:30 (one-time step `migration_online_days_v5` in the seed). Booked upcoming online periods on other days keep their bookings and take no new ones.

## Simpler dashboard for the clinic manager (December 2026)

- **No refund requests.** Refunds are agreed with the patient on WhatsApp. Patients cannot cancel a paid booking on the site (`contact_clinic_to_cancel`), including after a schedule change (the free move stays on the site). Staff cancel and record the amount returned in one step; money still owed after a cancel without an amount (e.g. a schedule-change cancel) shows on the booking with a «money_to_return» staff alert and is recorded there. The refunds page, its nav item, the Owner's banner and the approve/reject actions are gone; the refunds table stays as the record of money returned.
- **No full bookings list.** A period's patients open from Home or the Calendar (`/dashboard/period/[id]`); a patient's bookings from Patients, whose search also takes a booking code. The old `/dashboard/bookings` address redirects. The bookings download and the full backup moved to the Patients page.
- **Calendar shows every branch together**, each card naming its branch.
- **Home:** no attendance list (no-show is marked on the booking page when needed).

## Round 9 (December 2026)

- **Follow-up is worked out when read** (`FOLLOW_UP_SQL`, `followUpIds`): a visit is a follow-up when the patient has an earlier confirmed, not-missed visit in a period that was not cancelled, or when it was booked as one. Nothing stored changes; old bookings show the right form.
- **Online places are groups** (`onlineSeats`: egyptian, resident, abroad, foreign, urgent), each with a number of places and a price. A patient takes the first free place of their own groups, then the urgent place. The urgent place never costs less than the patient's own price. `releaseHours` before the period, unused places open to the groups chosen in `releaseTo`, always at the booker's own group price. Saving the groups resizes every online template and future open period. The old `onlinePricing` and `onlineRules` settings are no longer read.
- **Owner-only decisions** (`clinicRules`, `monthlyReport`, closing a branch or the online service). A branch closes only with no upcoming bookings left (`branch_has_bookings`).
- **Clinic day**: «تم» and «غائب» on each waiting patient; the absent list is visible to booking and confirmation staff. The doctor can turn attendance marking and visit forms off.
- **The clinic manager runs the whole schedule** (`schedule.manage`, `schedule.manage_exceptions`), including changing one period's time for a single day.
- **Patient space** moved out of the marketing site (`(portal)` route group): home with pending forms, next visit, visit summary and medicines; visits with the patient's own progress rating (-1 = worse, 0–10 = 0–100 %); prescriptions per visit with missing ones marked; questions for the doctor; all files as one zip. The doctor sees ratings, questions and medicines (`forms.view`).
- **Dark mode** is for the system only (patient space and dashboard): the `dark` class on `<html>`, stored per browser, removed on the public site.
- **Settings in calm rows**: each setting opens a small dialog (patients and staff).
- **Legal**: terms and privacy say where data is kept (Frankfurt, Germany), the consent to keeping it outside Egypt (Law 151 of 2020), that the clinic controls the data and the technology provider only processes it, and the provider's limited liability. Consent version `2026-12-15`. Uploaded files are stored in the database (Frankfurt); turning on blob storage would move new files elsewhere and the text would need changing.
- **Monthly report** by e-mail to owner accounts on the 1st (Cairo) for the month before, once per month (`monthly_report_YYYY-MM` marker). Nationality is known only for online bookings; clinic patients count as Egyptian.
- **Credit line** "Created by Clinivly" (`src/lib/brand.ts`) at the bottom of the site, the patient space and the dashboard.

## Assumptions to confirm with the owner (also in the README)

| Item | Default used |
| --- | --- |
| Regular visit price, Fifth Settlement | 2,500 EGP |
| Mohandessin periods | 13:00–15:00 and 18:00–20:00, Sat–Tue |
| Online consultation days / periods | Sun & Tue, 20:30–22:30 (the doctor works Sat–Wed) |
| Online capacity | 13 regular, no urgent |
| Reschedule / cancel limits | 6 h, 24 h, 2 reschedules, 100 % refund |
| Manual-transfer hold | Patients: 20 min to upload receipt + reference, then held while under review; staff WhatsApp bookings: 120 min inside contact hours |
| Doctor's portrait, biography, qualifications | Placeholders (editable in Website content; portrait file `public/brand/doctor-portrait.jpg`) |
| Mental-health helpline | Empty (Clinic settings → Contact) |
| Cards issued outside Egypt | Not assumed — depends on the Paymob account |
| Domain | Vercel URL for now (`APP_URL`) |
| Staff 2FA | Off during the trial (`STAFF_2FA_REQUIRED=false`), on at handover |

## Open questions (waiting for the clinic)

| Item | Current behaviour | Waiting for |
| --- | --- | --- |
| Paymob go-live | Payments run in test mode (`PAYMENT_PROVIDER=mock`, `ALLOW_MOCK_PAYMENTS=true`) | A guided setup session with the owner: API key, `PAYMOB_HMAC_SECRET` (callbacks are refused without it), integration IDs, then a low-value live test per `docs/PAYMOB_SETUP.md`. Refunds stay manual (no gateway refund calls). |

### Paymob callbacks tied to their order (December 2026)

Paymob's HMAC covers `order.id` but not `merchant_order_id` (our payment id). At checkout the Intention API's
`intention_order_id` is stored as `payments.provider_ref = "order:<id>"`; a callback (or inquiry result) whose
`order.id` differs is rejected (`payment.order_mismatch` in the audit log). Older payments without an `order:` reference
are unaffected. The reconcile job asks Paymob only about Paymob payments, so leftover test-mode payments are not sent to it.
The clinic settings Payment tab shows a readiness box (mode, which keys are set, the two callback addresses to paste).

### Online places listed one by one; price per group (December 2026)

`onlineSeats` is now `{ places: [{ accepts, releaseHours, releaseTo }], prices }` (`src/lib/online-places.ts`).
The number of online places per day is the length of the list, so it is written once and the groups can never add up
to more. Kinds: `egypt` (lives in Egypt, any nationality), `egyptianAbroad`, `foreignAbroad`, `urgent`. The price belongs
to the patient's group, never to the place; an urgent booking costs `max(urgent, own group)`.
A booking stores only its kind (`seat_category`). A new booking is accepted when every booking of the period plus the
new one can each be given a place of their own (bipartite matching), so the order of the places does not matter and a
released place is used only while it is really free. Each place has its own opening rule.
Settings saved in the earlier shape (a count per group) are read as the same places (`normalizeSeats`); bookings with the
earlier category names map to the new kinds. Saving lists upcoming days whose bookings no longer fit and asks before saving.

### Places are set beside prices, not in the schedule (December 2026)

Clinic settings → Prices and places holds the online places and, for each clinic branch, the regular and urgent places
of every period (`branchPlaces`). Saving updates the weekly periods and every upcoming period, except a day whose size
was set for that day only (a `capacity`/`keep` exception or an added/merged period). New weekly periods take the
branch's numbers. The schedule page shows days and times only; one-day changes stay under Exceptions.

### One address for the site; staff address (December 2026)

In production, a page opened on any address other than `APP_URL`'s host moves there with its path (old `*.vercel.app`
links in e-mails already sent keep working). `STAFF_HOST` is the staff address: its front page opens the dashboard and
dashboard links opened elsewhere move to it. API routes and static files answer on every address (payment callbacks).
The "Created by Clinivly" credit shows only on the public pages' footer, not in booking, patient or staff areas.

### Revenue chart removed (December 2026)

A revenue-over-time chart was built and removed at the owner's request: one rest week a month makes the line misleading.

### Manager job title; who may hand out which job (December 2026)

The booking role is shown as "Manager" (المديرة); its key stays `booking_staff`. It gained "record the result of the
confirmation call" so a manager can add a confirmation staff member, because nobody may hand out a job holding a
permission they lack. The staff screen lists only the jobs the signed-in person may hand out (the server refused the
rest already), a new member has no job preselected, and giving the owner job asks once more.

### Mail from the clinic domain (December 2026)

With `EMAIL_PROVIDER=resend` messages leave from `EMAIL_FROM` on the clinic domain, show `EMAIL_FROM_NAME`, and replies
go to the clinic mailbox (`EMAIL_REPLY_TO`, else `GMAIL_USER`). If Resend refuses a message or cannot be reached, the
same message leaves from the clinic mailbox and the outbox keeps the reason, so no patient message is lost in the switch.

### Courtesy visits (December 2026)

A visit the doctor gives at no charge is a confirmed booking with `complimentary = true`, price 0 and no payment row.
Income is the sum of payments, so a courtesy visit never appears in it; it still takes its place in the period and
counts as a visit. It is chosen in the payment step of a staff booking (permission `bookings.complimentary`: owner and
manager), or made from an unpaid booking on its page; it can go back to the listed price. A booking with money on it
must have the money returned first. The doctor's morning summary lists yesterday's courtesy visits with who recorded
them, and the revenue page lists the period's courtesy visits under the totals.

### One activity log that names who did what (December 2026)

`audit()` already recorded prices, periods, exceptions, settings, staff and money actions with the actor. The log page
now shows each entry in plain words with the actor's name, e-mail and job, and what changed (from → to), with filters by
person, kind of action and date. Page views and sign-ins are recorded too and shown on request. Added entries for
finishing a visit, the confirmation call result and deleting a weekly period. The manager role sees the log.
Rows are never edited or deleted, and no screen offers to.

### Deleting staff; a doctor who is not the owner (December 2026)

The owner can take a deactivated staff member off the list. The row is kept (`users.removed_at`) with sign-in wiped,
because the activity log, payments and bookings point at it; inviting the same address again brings the same record
back. A second doctor gets the `doctor` role: patients, medical files and finishing visits, with no money, settings or
staff powers; "owner" stays the one role with everything. A salary typed while adding a staff member becomes a row in
the salaries list. Sessions and pay per doctor are left for when a second doctor actually joins.

### Each person chooses their automatic e-mails (December 2026)

`src/server/lib/staff-emails.ts` lists the seven automatic e-mails and who may receive each. Reports (morning summary,
monthly report, weekly backup) are for owners and on by default; day-to-day alerts go to staff whose permissions cover
the work and are on by default, and an owner may switch them on for themselves. Choices are per person
(`users.email_prefs`), set on "My account". Sign-in codes and security notices are not optional.

### One address, two accounts; the developer role (December 2026)

An e-mail address is unique per kind of account (`users_email_kind_uq`), so the same person can hold a patient account
and a staff account. They are separate rows with separate passwords; each sign-in page (and each password reset) opens
only its own kind. The `developer` role is for whoever maintains the system: it stores no permissions and always
resolves to the manager's current list (`FOLLOWS` in `permissions.ts`), its list is not editable, and a grant to
someone holding it is refused and ignored. Day-to-day alerts start switched off for it.

### The patient's account stands apart from the public site (December 2026)

Booking (`/account/book`) and the payment pages live inside the patient layout; `/book` sends a signed-in patient
there, and sign-out lands on the sign-in page. The patient no longer types current medicines (the field stays in the
database and in the staff views for what was already entered). A prescription is uploaded on the visit it belongs to,
and one uploaded on its own can be filed under a visit of the same person. A patient can take a person off their
account: with no bookings the record is deleted; with bookings the clinic keeps the file (`left_account_at`) and only
the link to the account goes. Refused for the only person left and while a booking is in progress.

### Ready for Paymob (December 2026)

- **A card or wallet checkout keeps its place.** A `pending_payment` booking whose hold has not ended counts as taken,
  like a transfer hold (`takenSeats`, `takenSeatsSql`, `takenByCategory`, and the per-account/phone/device/address hold
  limits). Two patients can no longer both pay for the last place: the second one is told the period is full before
  paying. The hold lasts `policy.holdOnlineMin` minutes, and the Paymob intention is created with the same `expiration`,
  so the payment link stops working when the place is released. **Check in Paymob's test mode that the intention accepts
  `expiration` as written.** A payment that still lands after the hold ended is confirmed only if a place is free.
- **A late gateway payment never confirms a past period or a rest day.** A callback (or the daily check) that arrives
  after the period started, or for a day that is now a rest day, sets the booking to `needs_resolution` with a full
  refund request and a staff alert (`paid_after_period_started`, `paid_for_unavailable_day`). Staff confirming a
  transfer or cash are not affected. A paid move into such a period is refused the same way.
- **The rest of a confirmed booking's price can be paid online** (payment purpose `balance`): when the team moves a
  booking to a dearer period, or part of the price was not received, the patient's booking page offers the remaining
  amount before the visit. Courtesy visits and bookings with a move waiting for payment are excluded.
- **Test payments only in test mode.** `mockCheckoutOutcome` and `/api/webhooks/mock` refuse unless
  `PAYMENT_PROVIDER=mock` (and, on the live site, `ALLOW_MOCK_PAYMENTS=true`), so a test payment left from the trial can
  never be completed after the switch to Paymob.

### Six edge cases in the booking logic (December 2026)

- **Only a one-off period opens a rest day.** A one-day time change or a merge of the usual periods is stored as an
  `extra` exception (`day_change`, `merged`) but no longer opens a rest day (`opensRestDay`, `restOpeners`): it closes
  with the usual periods, is left out of the patient and staff lists, and its bookings are listed when a rest cycle
  would cover its date. A time change or merge made from one-off periods keeps opening the day (`day_change_extra`,
  `merged_extra`). Rows already saved as `merged`/`day_change` count as made from usual periods.
- **No "a place opened" email while staff clear a period.** A move or cancel made for a schedule change
  (`scheduleChange`, the "Move"/"Cancel, full refund" list shown when a change is refused) does not tell the waitlist,
  and the waitlist is never told about a period on a rest day. If staff clear a day and then do not close it, the
  waitlist is not told for those places.
- **Confirming a transfer before the receipt deadline is not a missed window.** Staff confirming the money while the
  window is still open records the receipt time, so the transfer is never counted as a strike.
- **Manual transfer is offered only when the whole receipt window fits** before booking closes
  (`transfer_too_late`); card and wallet stay available. A window is therefore never cut short.
- **Schedule changes lock the periods they touch.** Closing a day, joining periods, changing a period for one day,
  editing a weekly period and saving the rest cycle lock those periods and read their bookings again in the same
  transaction. A booking that lands meanwhile stops the change (`affected_bookings`, or `bookings_changed`: staff
  save again) instead of being left in a closed period.
- **A transfer amount that differs from what is owed is flagged.** The "change amount" permission is checked on the
  locked booking, the staff member sees the difference and confirms it once more (`transfer_amount_differs`), the
  team gets an alert, and money above the price opens a refund request (`transfer_more_than_price`). Less than owed
  confirms the booking with the rest still owed (payable online).
### Remaining pre-launch fixes (December 2026)

- **Paymob callbacks need an order number on record.** A Paymob payment saved without Paymob's order number cannot be
  matched to a signed callback, so its callback is refused (`payment.order_unknown`); asking Paymob directly still
  settles it. When the patient comes back from the payment page and the callback has not arrived, the return page asks
  Paymob for that one payment (at most every 30 seconds) instead of waiting for the morning check.
- **Staff edits.** Changing a staff member's email or switching them on/off follows "never someone above you"
  (`guardNotAbove`); nobody but the Owner switches their own account off; the fields are validated.
- **A patient's email fixed by the team is not confirmed by the team's word.** The new address gets a confirmation code
  (booking and uploads wait until it is confirmed) and the old address is always told.
- **Merging records.** A record from another account is never merged (`merge_different_accounts`). "Possible matches"
  offers a merge only when the account has exactly one person with that phone (family accounts often share one), and
  the confirmation names both records.
- **Payment method edits** change only on/off and the instructions.
- **A receipt under review holds its place for `transfer.reviewReleaseHours` (24, 0 = never).** Then the place is
  released and the Owner is alerted (`review_released`); the money can still be confirmed later. A transfer the team
  rejected counts as a missed window for the account.
- **The database is woken before the daily job** (and the connection waits up to 30 seconds), so the first step no
  longer times out at 5 AM.
- **Contact hours may run past midnight** (e.g. 13:00 to 01:00) in every hold and review timer.
- **Small security items.** The authenticator secret is stored encrypted with a key derived from `AUTH_SECRET`
  (changing that secret means setting the app up again); each authenticator code works once; checks of the current
  password, new payment requests and the public availability pages are rate-limited; meeting, map and social links
  accept web addresses only; the waiting list needs a confirmed email.
- The urgent check at payment time is covered by the hold added for card and wallet payments: a paid hold keeps its
  place, so a later change of the urgent rule no longer sends it to "needs resolution".

### Uploaded files in Cloudflare R2 (December 2026)

Uploaded files (prescriptions, tests, scans, receipts, passports) go to a private Cloudflare R2 bucket when
`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` are set (`R2_JURISDICTION=eu` for a bucket
in the EU jurisdiction). The database keeps only the metadata and the object key (`files.storage = 'r2'`,
`files.blob_pathname`). Requests to R2 are signed on the server (AWS Signature V4, Node's own crypto, no new package);
the bucket is never public. Files are still read on the server after the permission check and served from
`/api/files/[id]` with a five-minute signed token, so no bucket address ever reaches a browser. Files saved before
are not moved (they were test data): they stay in Postgres and still open. The database stays on Neon. The privacy text's defaults now say where files are kept; the live page is edited from the dashboard.

### Reports stay silent when there is nothing to say (December 2026)

The doctor received the morning summary on the weekly days off, with "no periods today" and zero patients. Rules now:
the morning summary is skipped on a day with no open period and no confirmed patient unless a discount, a courtesy
visit or a refund was recorded the day before (then the subject says so). A working day with no patients still gets
it. The weekly summary is skipped for a week with nothing in it and nothing booked ahead, and two summaries never go
out within three and a half days (changing the chosen weekday used to allow a second one). The monthly report is sent
on the 1st or, if the daily job did not run then, on one of the four days after; under "with the weekly summary" it
still goes on the 1st to anyone who switched the weekly summary off for themselves. The alert for the rest of a
confirmed booking's price no longer says "new paid booking".

### The doctor's e-mail page (December 2026)

Every automatic e-mail to the doctor is now chosen on one page, `/dashboard/emails` (owner accounts only; everyone
else keeps the list on "My account"). The weekly and monthly cards moved there from the clinic settings.

- **Two layers, shown as one switch.** Whether an e-mail reaches an owner is that owner's own choice
  (`users.email_prefs`). When, in what form and against which limit is a clinic setting only an owner may change:
  `dailyDigest` (hour, one e-mail for the day, one before each period, lead time), `weeklyDigest`, `monthlyReport`
  and `mailAlerts` (months without a visit, weekly income floor, "almost empty" count, waiting-list count). An owner
  switching the weekly summary or the monthly report on also turns the clinic-wide switch on.
- **New kinds all start off** (`startsOff`), owner only: booking recorded by reception, period full, day full,
  schedule or places changed, staff member added, weekly income below the floor, patients who stopped coming,
  end-of-day report, new patient from abroad (online), waiting-list demand, transfer waiting too long, discount /
  courtesy / refund, sensitive changes, coming period almost empty, patient answered "worse".
- **An alert never goes to the person who did the action**, and a failing alert never fails the action.
- **"Three months" is no longer fixed.** The follow-up list and its e-mail use `mailAlerts.lapsedMonths`, counted in
  calendar months (it was 90 days).
- **Timed e-mails run from the hourly job** and again from the daily job, each claiming a once-only marker row in
  `settings` (`daily_digest_<date>`, `period_digest_<session>`, `weekly_alerts_<date>`, `day_end_<date>`,
  `period_quiet_<session>`, `transfer_wait_<booking>`, and `period_full_`, `day_full_`, `waitlist_`, `abroad_` for the
  instant ones). The daily job prunes them after 45 to 60 days.
- **Sensitive changes are caught in `audit()`** by action name, only outside a transaction, and worded by the
  activity log's own describer, so the e-mail and the log never disagree.
- **Reports are designed HTML** (`report-html.ts`: tables and inline styles only, right to left) with the plain text
  kept beside them in the outbox. A change is never shown by colour alone: an arrow and words say it. Comparisons:
  the week against the week before (and four weeks against the four before), the month against the month before with
  income and profit as percentages; hidden when the period before has no figures.
- **A patient's own words are not e-mailed.** The "feels worse" alert carries the name and the visit date only.
- `EMAIL_PREVIEW_DIR` (developer machines, log provider only) writes each e-mail's page to a folder to look at.

### Staff e-mail access and the plain-words pass (December 2026)

- **The doctor may let a team member switch an e-mail on.** `users.email_access` lists the kinds an owner allowed
  that person beyond what the job gives. An allowed kind starts **off** and appears on the person's "My account";
  the person switches it on. Withdrawing the permission stops the e-mail at once (the stored choice is ignored).
  Only an owner may allow, never for another owner, never a kind the job already gives, and never `weekly_backup`
  (`ownerKeeps`: a full copy of the clinic's data). When and in what form a report goes out stays the clinic
  setting; a person who switches the weekly or monthly report on also turns the clinic-wide switch on, as an owner
  does. Re-inviting a removed person clears the list.
- **New alert `patient_added`** (owner only, starts off): a team member added a new patient, by manual booking or
  from the patients page. Name and who added it, never the phone.
- **One name per page.** The menu entry, the home tile and the page title now say the same words: "حجوزات الأسبوع"
  (was "التقويم"), "مواعيد العمل" (was "المواعيد"), "تحويلات تنتظر التأكيد", "الإيرادات", "نصوص الموقع",
  "الأسعار وإعدادات العيادة", "سجل الرسائل المرسلة", "حسابي".
- **Words, not codes.** Place counts read "عادي: 1 من 15" (no single-letter forms, and a kind with nothing in it is
  not shown); payment and outbox statuses are sentences; "WhatsApp" and "CSV" are written the way the team says
  them.
- **The new-booking calendar knows the working days** (`workingDays` in `schedule-changes.ts`, 62 days ahead):
  days with periods carry a dot and the page opens on the nearest one, so reception never lands on a day off.
- **Phone header keeps three things:** the menu button, the name and a labelled sign-out. Language and dark mode
  moved to the foot of the menu on phones.

### Day tools for a paper-first desk (December 2026)

- **One money page.** `/dashboard/money` with a tab per permission (`src/lib/money-tabs.ts`): profit
  (`reports.profit`), revenue (`reports.financial`), expenses and salaries (`expenses.manage`). The menu shows one
  entry when any tab is open to the person; a single tab is shown without a tab bar. `/dashboard/profit`,
  `/finance` and `/expenses` redirect to their tab so old links and e-mails keep working.
- **Return date.** `bookings.return_by` (date) and `return_set_by`, set by whoever holds `visits.mark_seen`, counted
  from the visit's day, only from a fixed list (1 and 2 weeks, 1, 2, 3 and 6 months). `returnsDue()` lists a patient
  whose latest attended visit carries a date within the coming week (or past it, as late) and who has nothing
  booked ahead; the next visit simply drops them from the list.
- **Undo** after "done" or "absent" is a bar for a few seconds on the clinic-day screen; it calls the same actions
  with the opposite value, so the activity log shows both.
- **Day sheet** (`/dashboard/day-sheet`, outside the menu layout so it prints clean): phone numbers only with
  `patients.view_contact`, amounts only with `payments.view`.
- **Search from any page.** `quickSearchAction` returns patients (with `patients.view`) and bookings by code (with
  `bookings.view`). Matching by mobile is turned off for anyone without `patients.view_contact`, here and on the
  patients page, so a number cannot be used to find a person one may not see the number of.
- **Home figures for owners only.** This month so far against the same number of days of the month before, the last
  seven days against the seven before, and `settings.monthTarget` (owner only). A change is an arrow plus words;
  three times or more is written as "N times" rather than a large percentage.

