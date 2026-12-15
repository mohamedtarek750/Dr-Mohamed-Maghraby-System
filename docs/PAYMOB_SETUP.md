# Switching from test mode to Paymob

The site launches with `PAYMENT_PROVIDER=mock` (no money is charged; a "Test mode" banner is shown). Going live needs **only environment variable changes** — no code change. Do the steps in order.

## 1. Get the keys from the Paymob dashboard

In the Paymob merchant dashboard (Settings / Developers → API keys):

| Paymob value | Vercel environment variable |
| --- | --- |
| Secret key | `PAYMOB_SECRET_KEY` |
| Public key | `PAYMOB_PUBLIC_KEY` |
| HMAC secret | `PAYMOB_HMAC_SECRET` |
| API key (used to ask Paymob about payments whose callback never arrived) | `PAYMOB_API_KEY` |

## 2. Enter one integration ID per payment method

In Paymob → Developers → Payment integrations, copy the **integration ID** of each method the account has, and set the matching variable. Leave a variable empty to hide that method.

| Method | Variable |
| --- | --- |
| Cards (Visa / Mastercard / Meeza) | `PAYMOB_INTEGRATION_CARD` |
| Mobile wallets | `PAYMOB_INTEGRATION_WALLET` |
| Apple Pay | `PAYMOB_INTEGRATION_APPLE_PAY` |
| Google Pay | `PAYMOB_INTEGRATION_GOOGLE_PAY` |
| valU, Sympl, Souhoola, Halan, Aman, Forsa, Contact, Premium, TRU, MOGO | `PAYMOB_INTEGRATION_VALU`, `…_SYMPL`, `…_SOUHOOLA`, `…_HALAN`, `…_AMAN`, `…_FORSA`, `…_CONTACT`, `…_PREMIUM`, `…_TRU`, `…_MOGO` |
| Bank installments | `PAYMOB_INTEGRATION_BANK_INSTALLMENTS` |
| Kiosk | `PAYMOB_INTEGRATION_KIOSK` |

A method is shown to patients only when it is **switched on** in Dashboard → Clinic settings → Payment methods **and** its integration ID is set. Cards, wallets, Apple Pay and Google Pay are switched on by default. Kiosk payment is not instant: enabling it shows a warning because the seat stays held until the kiosk reference expires (capped at the booking-close time).

## 3. Set the webhook (callback) addresses in Paymob

For **every** integration, set:

- **Transaction processed callback:** `https://<your-site>/api/webhooks/paymob`
- **Transaction response callback (redirect):** `https://<your-site>/pay/return`

`<your-site>` is the value of `APP_URL` (the Vercel URL now, the custom domain later). Both addresses are shown with a Copy button in Dashboard → Clinic settings → Payment → Online payment, next to a readiness box that ticks each key once it is set (values are never shown). Bookings are confirmed **only** by the server-to-server callback after its HMAC signature, amount and currency are checked, and after its Paymob order number matches the order created for that payment (Paymob's HMAC does not cover our own reference, so a signed callback for one booking cannot be re-sent for another). The redirect is informational.

## 4. Switch the provider

In Vercel → Project → Settings → Environment Variables (Production):

1. Set `PAYMENT_PROVIDER=paymob`.
2. **Delete** `ALLOW_MOCK_PAYMENTS`.
3. Redeploy (Deployments → … → Redeploy).

The "Test mode" banner disappears.

## 5. Make one real low-value payment and refund it

1. Temporarily lower one price (Dashboard → Clinic settings → Prices), e.g. Online consultation regular to 10 EGP.
2. Book that slot from a phone and pay with a real card.
3. Check: the booking shows **Confirmed**, the payment appears in Dashboard → Finance under the card method.
4. Cancel the booking as the patient, then approve the refund in Dashboard → Refunds. It is sent through Paymob automatically; check the refund in the Paymob dashboard.
5. Restore the real price.

If step 3 fails, the most likely cause is a wrong `PAYMOB_HMAC_SECRET` or a callback URL that does not match `APP_URL`; Dashboard → Audit log shows `payment.webhook_rejected` entries.

## Cards issued outside Egypt

Whether foreign cards are accepted depends on the clinic's Paymob account. Ask the Paymob account manager. Patients abroad can also use the **International bank transfer** method (off by default; Clinic settings → Payment methods), which follows the same "waiting for transfer" flow as InstaPay.
