# Payments: Paystack or Polar

Premium and coins are bought through a hosted checkout. The app never sees card details. The server decides what a payment is worth, so nothing the browser sends can change the price or the reward.

Two providers are built in. **Paystack** (paystack.com) is used when `PAYSTACK_SECRET_KEY` is set; otherwise **Polar** (polar.sh) when `POLAR_ACCESS_TOKEN` is set. Set `PAYMENT_PROVIDER=paystack` or `polar` to force one. Both feed the same tables, so Premium days, coins, refunds and the admin Users page behave identically whichever you use.

Needs the **Account Premium and coins** flag on (Admin > Remote config), as in `docs/ADMIN.md`. Guests keep the local demo. Run `supabase/migrations/003_payments.sql` first (after 001 and 002); Paystack needs no further migration.

# Paystack

Flow: app -> `POST /api/checkout` (signed-in users only) -> Paystack's payment **window opens on top of the app** (InlineJS, no redirect) -> payment -> the window closes and Paystack calls `POST /api/paystack-webhook`. If the window can't load (blocked or offline) the app falls back to Paystack's hosted page, which returns to `/premium` or `/coins`. The app confirms the payment as soon as the window reports success with `POST /api/checkout {reference}` (the server asks Paystack, then grants), and the webhook is the safety net if the person closes the tab. Whichever lands first grants; the other is a no-op.

## Set up (use Paystack's test mode first)

1. In Paystack > Settings > API Keys & Webhooks copy the **secret key** (`sk_test_...`) into `PAYSTACK_SECRET_KEY` (Vercel > Environment Variables). Never put it in the app code.
2. Set the **Webhook URL** (test and live are separate fields) to `https://app.myscoutwave.com/api/paystack-webhook`. No events need selecting: the handler uses `charge.success` and `refund.processed` and ignores the rest.
3. Pick the currency: `PAYSTACK_CURRENCY` is one of `NGN` (default), `GHS`, `ZAR`, `KES`, `USD`, and it has to be enabled on your Paystack account (USD usually needs a request to Paystack).
4. Set the prices, in whole currency units, as JSON in `PAYSTACK_PRICES`, for example in naira:

   ```
   {"premium:1m":15000,"premium:12m":95000,"coins:10":1500,"coins:50":6000,"coins:120":12000,"coins:300":22000}
   ```

   With `PAYSTACK_CURRENCY=USD` you can leave it empty: the app's own $9 / $59 / $0.99 / $3.99 / $7.99 / $14.99 apply. For any other currency an item with no price is simply not for sale (checkout answers "isn't available"); nothing is converted from an exchange rate. The app reads these prices from `GET /api/checkout` and shows them on the Premium and Coins screens, so the screen and the charge cannot disagree.
5. **Redeploy** after changing environment variables.
6. Test: sign in, open Premium, pay with a Paystack test card, and watch Admin > Users for the new end date. Then swap in the live key and the live webhook URL.

## Behaviour

- **The page policy allows Paystack, and only Paystack.** For the window, `vercel.json` lets the app load one script (`https://js.paystack.co`), frame `https://checkout.paystack.com` / `https://standard.paystack.co`, and connect to `api.paystack.co`. `tests/security.test.mjs` pins exactly that. Polar users are unaffected.
- **The server sets the price.** The amount, currency and a unique reference (`sw_...`) are chosen on the server. A payment is honoured only if Paystack reports it `success`, in the configured currency, for at least the item's price, and for an item and account that this app put in the payment's metadata. Anything else on the same Paystack account (other shops, other references) is ignored.
- **Confirmed twice.** The webhook signature (HMAC-SHA512, `x-paystack-signature`) is checked, and then the payment is looked up with Paystack before anything is granted. A forged or replayed webhook cannot grant anything.
- **Once only.** Every reference is stored in `payment_events`; repeats, retries and the webhook racing the return page are acknowledged and ignored.
- **Only the buyer can confirm.** `POST /api/checkout {reference}` refuses a payment that belongs to another account.
- **Premium stacks.** A second purchase extends from the current end date. A permanent (admin-granted) Premium stays permanent.
- **Refunds.** `refund.processed` for a full refund takes the purchase back (coins down to zero at most, Premium days off the end date). A **partial** refund is logged and left alone: adjust it by hand under Admin > Users. Every coin movement is in `coin_ledger` as `purchase:<reference>` / `refund:<reference>`, actor `paystack`.
- **Don't change the currency or prices while payments are in flight.** A payment started at the old price no longer matches the new one and is held back (it is logged as "does not match the price" and can be granted by hand in Admin > Users).
- Paystack needs an **email address** on the account to take a payment.

---

# Polar (polar.sh)

Premium and coins are bought through Polar's hosted checkout. The app never sees card details. The server decides what a payment is worth from the **Polar product id**, so nothing the browser sends can change the price or the reward.

Flow: app -> `POST /api/checkout` (signed-in users only) -> Polar checkout page -> payment -> Polar calls `POST /api/polar-webhook` -> the server adds Premium days / coins -> the app picks it up (it checks for a few seconds after returning to `/premium?checkout=success`).

Needs the **Account Premium and coins** flag on (Admin > Remote config), as in `docs/ADMIN.md`. Guests keep the local demo.

## Set up (do it in Polar's sandbox first)

1. **Run** `supabase/migrations/003_payments.sql` in the Supabase SQL editor (after 001 and 002). Admin > Overview shows a "Payments (Polar)" check.
2. In Polar create **one-time** products (not subscriptions):

   | Item | Product | Suggested price |
   |---|---|---|
   | Premium, 1 month (adds 30 days) | `POLAR_PRODUCT_PREMIUM_1M` | $9 |
   | Premium, 12 months (adds 365 days) | `POLAR_PRODUCT_PREMIUM_12M` | $59 |
   | 10 coins | `POLAR_PRODUCT_COINS_10` | $0.99 |
   | 50 coins | `POLAR_PRODUCT_COINS_50` | $3.99 |
   | 120 coins | `POLAR_PRODUCT_COINS_120` | $7.99 |
   | 300 coins | `POLAR_PRODUCT_COINS_300` | $14.99 |

   The prices shown in the app are fixed text in `PremiumScreen.js` and `CoinsScreen.js`: keep them equal to the prices in Polar.
3. In Polar > Settings create an **Organization Access Token** (it must be allowed to create checkouts) and add it as `POLAR_ACCESS_TOKEN`.
4. In Polar > Settings > Webhooks add the endpoint `https://app.myscoutwave.com/api/polar-webhook`, format **Raw**, subscribe to `order.paid` and `order.refunded`. Copy its secret into `POLAR_WEBHOOK_SECRET`.
5. Add the six `POLAR_PRODUCT_*` ids in Vercel. For sandbox testing also set `POLAR_SERVER=sandbox` (sandbox has its own token, products and webhook). **Redeploy** after changing environment variables.
6. Test: sign in, open Premium, pay with Polar's sandbox test card, and watch Admin > Users for the new end date. Then repeat with live credentials and remove `POLAR_SERVER`.

## Behaviour

- **Once only.** Every Polar order id is stored in `payment_events`; a repeated or retried webhook is acknowledged and ignored.
- **Premium stacks.** A second purchase extends from the current end date. A permanent (admin-granted) Premium stays permanent.
- **Refunds.** `order.refunded` takes the purchase back: coins down to zero at most, Premium days off the end date. Every coin movement is in `coin_ledger` as `purchase:<order>` / `refund:<order>`.
- **Verified.** The webhook checks the Standard Webhooks signature and rejects anything older than 5 minutes. Orders for products that aren't in the table above are ignored.
- If Polar can't reach the endpoint it retries; if granting fails the order is released so the retry can succeed.
