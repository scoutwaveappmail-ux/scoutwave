# Scoutwave

Football livescores, predictions, odds and stats. Vanilla JS PWA (no framework), Supabase auth and database, API-Football data through Vercel serverless functions.

## Setup

Vercel hosts the app **and** the backend (serverless functions in `api/`, handlers in `server/`), and **every environment variable lives in Vercel**. Supabase is only the database and sign-in.

1. Run the SQL migrations in Supabase (`docs/SETUP.md` section 3).
2. Import the repo in Vercel (framework: Other, no build command). Add the variables from `.env.example` under Project > Settings > Environment Variables: the first block (required), plus the admin block. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must be added by hand. Everything else is optional, see `docs/ENV_ADVANCED.md`.
3. Deploy, then run `supabase/cron.sql` in the Supabase SQL editor (read the two steps at its top). It makes the database call `https://app.myscoutwave.com/api/cron`; change the address if your domain differs.

Pushing to Git deploys the front end and the backend together. Changing an environment variable needs a redeploy.

To check crawler pages after deploying: `curl -I -A googlebot https://your-domain/` should say `content-type: text/html`.

## Layout

Docs are in `docs/` (start with `SETUP.md` and `DEPLOY.md`); history is in `CHANGES.md`.

- `api/` and `server/` – the backend: Vercel functions (`public.js`, `account.js`, `seo.js`, `cron.js`, `mingt.js`, `football.js`, `image-proxy.js`, `paystack-webhook.js`) and the handlers they load.
- `api/football.js` – allow-listed proxy to API-Football (key from env, edge caching per endpoint).
- `src/api/footballApi.js` – client with TTL cache + request de-duplication (protects your daily quota).
- `src/api/supabase.js` – minimal Supabase auth client (password, Google, recovery, profile update).
- `src/store.js`, `src/router.js`, `src/App.js` – state, path routing, rendering.
- `server/mcp.js` – MCP server at `/mcp` for AI assistants (read-only tools; see `docs/MCP.md`).
- `src/config.js` – public settings (support email, social links, version). Confirm before launch.
- `sw.js`, `manifest.webmanifest`, `icons/` – PWA install + offline shell.

## Still prototype

VIP tips (sample data), coins/premium (free, stored in localStorage), news (TheNewsAPI via server/news.js, needs NEWS_ACCESS), language and notification settings (saved, not applied). See CHANGES.md.
