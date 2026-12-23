# Advanced and optional environment variables

`.env.example` only lists the few variables you need to start. Everything below is optional: each one has a safe
default in the code, so leave it out unless you want to change that behaviour. Set them the same way:
in Vercel: Project > Settings > Environment Variables (then redeploy).

Groups: extra football sources (GOAL, KickoffAPI, Highlightly), prediction tuning (`PREDICT_*`, `GRADE_MAX_SHARE`,
DeepSeek notes), SEO, admin session options, push quota, the MCP endpoint, `ADMIN_EMAIL` and `ALLOWED_HOSTS`.

```sh
# Vercel environment variables (Project > Settings > Environment Variables). Redeploy after changing them.
# REQUIRED here: SITE_URL (your public https address, no trailing slash).
# ALLOWED_HOSTS: optional extra hostnames (comma-separated) that serve the app, e.g. your-app.vercel.app
# ALLOWED_HOSTS=
# SCOUTWAVE_FOOTBALL_API_KEY=your_api_football_key_here
# TheNewsAPI token (https://www.thenewsapi.com) used by api/news.js
# NEWS_ACCESS=your_thenewsapi_token_here

# Optional second football data source (https://goal-api.com/dashboard). Used for day and live match lists only.
# GOAL_API_KEY=your_goal_api_key
# fallback (default): only when API-Football can't answer. first: GOAL answers those lists, API-Football is the backup. off: never.
# GOAL_API_MODE=fallback
# Optional third football data source (https://app.kickoffapi.com/portal). Day and live match lists only.
# Switch providers on/off and pick the primary one in /mingt-t -> Remote config. See docs/KICKOFF_API.md.
# KICKOFF_API_KEY=your_kickoffapi_key
# KICKOFF_LIVE_TTL=60
# KICKOFF_DAY_TTL=300
# Optional fourth football data source + video highlights (https://highlightly.net/dashboard). See docs/HIGHLIGHTLY.md.
# HIGHLIGHTLY_API_KEY=your_highlightly_key
# Optional: your public domain, used for canonical URLs and the sitemap
SITE_URL=https://app.myscoutwave.com
# --- Admin dashboard (/mingt-t): see docs/ADMIN.md; generate values with `node scripts/admin-setup.mjs "passphrase"`
# ADMIN_PASSWORD_HASH=
# ADMIN_SESSION_SECRET=
# ADMIN_TOTP_SECRET=
# ADMIN_EMAIL=
# --- Payments (Polar, polar.sh): see docs/PAYMENTS.md
# POLAR_ACCESS_TOKEN=
# POLAR_WEBHOOK_SECRET=
# Use "sandbox" while testing with Polar's sandbox (sandbox.polar.sh); leave empty for live payments.
# POLAR_SERVER=
# One Polar product id per item (one-time products, not subscriptions).
# POLAR_PRODUCT_PREMIUM_1M=
# POLAR_PRODUCT_PREMIUM_12M=
# POLAR_PRODUCT_COINS_10=
# POLAR_PRODUCT_COINS_50=
# POLAR_PRODUCT_COINS_120=
# POLAR_PRODUCT_COINS_300=
# --- Server-side predictions: see docs/PREDICTIONS.md
# Required: The scheduled jobs send this as "Authorization: Bearer ..." (see supabase/cron.sql). Any long random string (16+ characters).
# CRON_SECRET=
# Football API quota protection. The jobs never touch a share of the day's limit, so the app and push alerts always have requests:
# share of the day's limit kept free (default 0.3), the most one prediction run may spend (default 0.4), the same for grading (default 0.15).
# A low quota never breaks anything: the most important matches (top leagues first) are covered and tomorrow's run carries on.
# PREDICT_KEEP_FREE_SHARE=
# PREDICT_MAX_SHARE=
# GRADE_MAX_SHARE=
# Extra requests held back on top (default 1)
# PREDICT_RESERVE=
# Optional: league ids (comma-separated) to predict before everything else, e.g. 39,140. Default order: src/predictions/tiers.js
# PREDICT_PRIORITY=
# How many days ahead to predict (default 7, up to 14)
# PREDICT_DAYS=
# Safety ceiling on requests per run (default 300) and the share of the remaining quota it may use (default 1 = all of it)
# PREDICT_MAX_CALLS=
# PREDICT_QUOTA_SHARE=
# How long the lists of days 3-7 are remembered, in minutes (default 720), and the run's own time limit in ms (default 45000)
# PREDICT_LIST_CACHE_MINUTES=
# PREDICT_TIME_BUDGET_MS=
# Optional: only these league ids, comma-separated (empty = every competition that has a league table)
# PREDICT_LEAGUES=
# Optional: 1 = also fetch bookmaker odds to compare against (costs extra football API requests)
# PREDICT_ODDS=
# PREDICT_ODDS_BOOKMAKER=
# Optional: DeepSeek writes a short plain-language note for the N most confident matches each run. It never changes a probability.
# DEEPSEEK_MODEL: empty = deepseek-v4-pro (advanced). Use deepseek-flash for a cheaper, faster option.
# DEEPSEEK_API_KEY=
# DEEPSEEK_MODEL=
# PREDICT_EXPLAIN_MAX=
# Optional: matches that must be graded before the app shows an accuracy figure (default 200)
# PREDICT_MIN_PUBLISH=
# --- Push notifications: see docs/NOTIFICATIONS.md. Generate the keys with:  node scripts/generate-vapid.mjs
# VAPID_PUBLIC_KEY=
# VAPID_PRIVATE_KEY=
# VAPID_SUBJECT=
# Optional: share of today's football API quota the alert job must leave free for the app (default 0.25)
# PUSH_KEEP_FREE_SHARE=
# --- Admin sign-in (see docs/ADMIN.md). ADMIN_TOTP_SECRET is required: without it nobody can sign in.
# Optional: minutes of inactivity before an admin session ends (default 30, allowed 5 to 240)
# ADMIN_IDLE_MINUTES=
# Optional: 1 = also end a session if the network (IP range) changes. Safer, but signs you out when a phone changes network.
# ADMIN_BIND_IP=
# --- Search engine optimisation: see docs/SEO.md
# SITE_URL (your public https address, no trailing slash) is also used by canonical links, sitemaps and link previews.
# Search Console / Bing verification: paste ONLY the content value of the verification meta tag
# GOOGLE_SITE_VERIFICATION=
# BING_SITE_VERIFICATION=
# Optional: your X (Twitter) handle for link previews, e.g. scoutwave
# TWITTER_SITE=
# Optional: 1 = list clubs of the 12 main leagues in the sitemap (about 12 football API requests a day)
# SITEMAP_CLUBS=
# Football API requests crawlers may use per day for club, player, venue and match pages (default 400)
# SEO_MAX_CALLS_PER_DAY=
# AI crawlers in robots.txt: allow (default), training-only (block model-training crawlers, keep AI search), or block
# AI_CRAWLERS=

# Public prediction tables on /predictions pages (1 X 2 chances, pick, likely score). On by default; 0 = confidence only.
# SEO_SHOW_PICKS=
# How predictions get their data: auto (default: league tables, switching to one request per match if the plan refuses them), table, or match
# PREDICT_SOURCE=
# Seconds to wait after a per-minute refusal from the football data service, in milliseconds (default 7000)
# PREDICT_RATE_WAIT_MS=

# --- MCP server (POST /mcp): see docs/MCP.md
# 1 = switch the MCP endpoint off (it answers 404). Tool calls allowed per IP per minute (default 60).
# MCP_DISABLED=
# MCP_RATE_PER_MIN=
```
