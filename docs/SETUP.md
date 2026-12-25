# Setup checklist: everything needed for Scoutwave to work

Do these in order. Each section says what stops working if you skip it. Details live in the doc named in each section.

## 1. Accounts you need

| Service | Used for | Needed? |
|---|---|---|
| GitHub + **Vercel** | Hosting the app and the backend (serverless functions), and every environment variable | Required |
| **Supabase** | Database and sign-in: accounts, Premium and coins, stored predictions, admin, push devices, the scheduled jobs | Required |
| **API-Football** (api-sports.io) | Fixtures, live scores, standings, lineups, teams and club search | Required (a paid plan is advised: the free one is 100 requests a day) |
| **TheNewsAPI** (thenewsapi.com) | The News tab | Required for news |
| **GOAL API** (goal-api.com) | A second source for day and live match lists: 1,000 free requests a day against API-Football's 100 | Optional (`docs/GOAL_API.md`) |
| **Polar** (polar.sh) | Selling Premium and coins | Only to take payments |
| **Formspree** | Emailing you feedback, issue and contact messages | Only for the email copy (a copy is also stored in the admin inbox) |
| **Google Cloud** (OAuth client) | "Continue with Google" sign-in, configured inside Supabase | Only for Google sign-in |
| **DeepSeek** | A short written note on the most confident predictions | Optional |
| Google Search Console, Bing Webmaster | Search verification | Optional |

## 2. Environment variables (Vercel: Project > Settings > Environment Variables)

Add them for Production (and Preview if you use it), then **redeploy**: Vercel applies changes only to new deployments. `.env.example` can be imported in one go. Mark keys and secrets as **Sensitive**.

**Required to start**
| Variable | Where it comes from |
|---|---|
| `SCOUTWAVE_FOOTBALL_API_KEY` | API-Football dashboard |
| `SUPABASE_URL` | Supabase > Project Settings > API (Project URL) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase > Project Settings > API (service role, **secret**, never put it in the app). Not automatic on Vercel: you must add it |
| `CRON_SECRET` | Any long random string (16+ characters). The scheduled jobs send it (`supabase/cron.sql`) |
| `SITE_URL` | Your public address, no trailing slash, e.g. `https://app.myscoutwave.com` |
| `NEWS_ACCESS` | TheNewsAPI token |

**Admin dashboard** (`/mingt-t`): run `node scripts/admin-setup.mjs "a long passphrase"` and paste what it prints.
`ADMIN_PASSWORD_HASH`, `ADMIN_SESSION_SECRET`, `ADMIN_TOTP_SECRET` (required: nobody can sign in without it), `ADMIN_EMAIL`.

**Payments (Polar)**: `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_PRODUCT_PREMIUM_1M`, `POLAR_PRODUCT_PREMIUM_12M`, `POLAR_PRODUCT_COINS_10`, `POLAR_PRODUCT_COINS_50`, `POLAR_PRODUCT_COINS_120`, `POLAR_PRODUCT_COINS_300`. Add `POLAR_SERVER=sandbox` while testing and remove it for live payments. See `docs/PAYMENTS.md`.

**Push notifications**: run `node scripts/generate-vapid.mjs` and add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a real `mailto:` address). Never change them later or every signed-up device stops receiving. See `docs/NOTIFICATIONS.md`.

**Optional**
- Second football source: `GOAL_API_KEY` from goal-api.com/dashboard, and `GOAL_API_MODE` (`fallback` default, `first`, or `off`). Check the key with `GOAL_API_KEY=... node scripts/goal-probe.mjs`. See `docs/GOAL_API.md`.
- Predictions: `DEEPSEEK_API_KEY` (+ `DEEPSEEK_MODEL`, `PREDICT_EXPLAIN_MAX`), `PREDICT_DAYS`, `PREDICT_LEAGUES`, `PREDICT_PRIORITY`, `PREDICT_ODDS`, `PREDICT_KEEP_FREE_SHARE`, `PREDICT_MAX_SHARE`, `GRADE_MAX_SHARE`, `PREDICT_SOURCE`, `PREDICT_MIN_PUBLISH`. See `docs/PREDICTIONS.md`.
- SEO: `GOOGLE_SITE_VERIFICATION`, `BING_SITE_VERIFICATION`, `TWITTER_SITE`, `SITEMAP_CLUBS`, `SEO_MAX_CALLS_PER_DAY`, `AI_CRAWLERS`, `SEO_SHOW_PICKS`. See `docs/SEO.md`.
- Other: `PUSH_KEEP_FREE_SHARE`, `FOOTBALL_PROXY_FLOOR`, `ADMIN_IDLE_MINUTES`, `ADMIN_BIND_IP`, `MCP_DISABLED`, `MCP_RATE_PER_MIN`.

Never commit real keys. `.env.example` lists the names you need; optional ones are in `docs/ENV_ADVANCED.md`.

## 3. Supabase

1. Create a project. In **SQL Editor** run the migrations **in order**: `001_admin`, `002_entitlements`, `003_payments`, `004_predictions`, `005_usage_and_push`, `006_admin_security`, `007_placement_stats`, `009_api_cache`, `010_service_errors`, `011_lineup_alerts`, `012_follow_players`, `013_admin_emails` (plus `008_error_events`). `supabase/all_migrations.sql` is the same set in one file. Without `004` there are no stored predictions, so the VIP tab and Slip Generator stay empty.
2. **The app's own project address and key are written into `src/api/supabase.js`** (`SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, the publishable/anon key). Replace both with your project's, or sign-in will talk to someone else's project. The publishable key is safe in the browser because every table has Row Level Security on.
3. **Authentication > URL Configuration**: Site URL = your `SITE_URL`; add `https://<your domain>/auth` (and `http://localhost:3000/auth` for local work) to Redirect URLs.
4. **Authentication > Providers**: enable Email (decide whether to require email confirmation) and, for Google sign-in, enable Google with a Google Cloud OAuth client (its redirect address is shown in Supabase).

## 4. Other service settings
- **Polar**: one-time products at the prices in `PremiumScreen.js` and `CoinsScreen.js`; webhook `https://<your domain>/api/polar-webhook`, format Raw, events `order.paid` and `order.refunded`.
- **Formspree**: the form address is set in `src/api/feedback.js`; change it to your own form.
- **Domain**: add it in Vercel; redirect `www` to the bare domain (or the reverse).

## 5. Deploy and first start
1. Import the repo in Vercel (framework: Other, no build command), add the environment variables from section 2, and deploy. The backend deploys with the app.
2. Run `supabase/cron.sql` in the Supabase SQL editor (read the two steps at its top): it makes the database call `https://app.myscoutwave.com/api/cron` on a schedule. Change the address if your domain differs.
3. Open `/mingt-t`, sign in with your passphrase and authenticator code. **Overview** shows a check for every service and secret.
4. **Admin > Remote config**: switch on **predictions**, and the flags for **account Premium and coins** and **server-side entitlements** when you are ready for real payments (`docs/ADMIN.md`).
5. **Create the first predictions** (otherwise the VIP tab and Slip Generator are empty until 06:00 UTC):
   `curl -H "Authorization: Bearer $CRON_SECRET" "https://<your domain>/api/cron?task=predict"`
   `supabase/cron.sql` then runs `grade` at 04:30 UTC and `predict` at 06:00 UTC daily.
6. **Push alerts** need a job every minute: uncomment the `scoutwave-push` line in `supabase/cron.sql`, unless an outside scheduler already does it.

## 6. After it is live
- Search Console and Bing: verify with the two variables, then submit `https://<your domain>/sitemap.xml` (`docs/SEO.md`).
- Test payments in Polar's sandbox first, then remove `POLAR_SERVER`.
- Run `npm test` before every deploy.
