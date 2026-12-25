# Payments with Paystack

Premium (7 or 30 days) and coin packs are one-time payments; nothing renews automatically.
Prices live in `src/plans.js` and are charged in naira.

## Set up (with your test key first)
1. Run `supabase/migrations/003_payments.sql` in the Supabase SQL editor (after 001 and 002).
2. Add `PAYSTACK_SECRET_KEY` to the Vercel environment variables.
3. In Paystack, Settings, API Keys & Webhooks, set the Webhook URL to `https://<your domain>/api/paystack-webhook`.
4. Turn on the `serverEntitlements` flag in the admin dashboard.
5. Make a test purchase and check the account shows Premium.

Full refunds take the days back automatically. Partial refunds are only logged: adjust those by hand.
