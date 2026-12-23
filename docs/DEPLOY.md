# Deployment

| Part | Runs on | Deploy with |
|---|---|---|
| App (`index.html`, `src/`, `icons/`, `mingt-t/`, `sw.js`) | Vercel, static files | push to Git / `vercel --prod` |
| Backend (`api/`, `server/`) | Vercel serverless functions | the same push (it deploys together with the app) |
| Environment variables | Vercel > Project > Settings > Environment Variables | change, then redeploy |
| Database and sign-in | Supabase | migrations in `supabase/migrations/` |
| Scheduled jobs | Supabase `pg_cron`, calling `https://<your domain>/api/cron` | `supabase/cron.sql` |

`vercel.json` maps the short addresses (`/api/config`, `/api/me`, `/mcp`, `/sitemap.xml`, the crawler pages) to the entry points. First-time steps are in `README.md`.

## Limits to know
- Vercel's free (Hobby) plan allows 12 functions per deployment and every non-underscore file in `api/` counts as one. There are 8. `npm test` fails if the count grows past 10.
- `api/cron.js` and `api/mingt.js` get a 60 second limit (`vercel.json`); the prediction run stops cleanly before it.
- Vercel Hobby crons run once a day at most, so the schedule stays in Supabase `pg_cron`.

## Adding an endpoint
1. Write the handler in `server/<name>.js` (`export default async function handler(req, res)`).
2. Add it to the route table in `api/public.js` (or `api/account.js` for signed-in endpoints) and add its name to the matching `/api/:route(...)` rewrite in `vercel.json`.
3. `npm test`, then push.
