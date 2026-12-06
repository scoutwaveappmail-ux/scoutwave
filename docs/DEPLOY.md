# Deployment and the 12-function limit

Vercel's free (Hobby) plan allows **at most 12 serverless functions per deployment**, and every file in `api/` whose name doesn't start with an underscore counts as one. Past 12 the whole deployment fails with "No more than 12 Serverless Functions can be added to a Deployment on the Hobby plan". The project had grown to 22; it is now **9**, with room for a few more.

## How it is organised
| Where | What |
|---|---|
| `api/*.js` (no underscore) | The 9 functions: `football`, `mingt` (admin), `cron`, `polar-webhook` and `paystack-webhook` (each needs the raw request body to check the signature, so they stay alone), `image-proxy`, `seo` (crawler pages and sitemap/feed/robots/llms), `public` and `account` |
| `api/_*.js` | Shared helpers (database access, accounts, jobs). The underscore keeps Vercel from turning them into functions |
| `server/*.js` | The actual handlers for the small endpoints: config, news, predictions, accuracy, usage, placement-event, csp-report, feedback, push, me, spend, checkout, sitemap, feed, robots, llms |

`api/public.js`, `api/account.js` and `api/seo.js` are small entry points that load the right handler from `server/` on demand. The addresses did **not** change: `vercel.json` rewrites `/api/config` to `/api/public?route=config`, `/api/me` to `/api/account?route=me`, `/sitemap.xml` to `/api/seo?doc=sitemap`, and so on, so the app, the admin and the search engines call the same URLs as before.

## Updating from a zip: deleted files are not deleted
Copying a new version over an old one adds and replaces files but **never removes** the ones that were taken out. In 0.27.1 sixteen files moved from `api/` to `server/`; if the old copies stay behind in `api/`, each still counts as a function and the deployment keeps failing with the same 12-function message.

Check and fix it from the project folder:
```
node scripts/clean-stale-functions.mjs --dry     # shows the old files it would remove
node scripts/clean-stale-functions.mjs           # removes them (only when the same handler exists in server/)
ls api | grep -v '^_'                            # should list exactly 9 files:
                                                 # account.js cron.js football.js image-proxy.js mingt.js paystack-webhook.js polar-webhook.js public.js seo.js
```
Then commit the deletions and push (`git add -A`, `git commit`, `git push`). `npm test` also fails with the list of old files if any are left, and a `.vercelignore` lists them so command-line deploys skip them.

## Adding an endpoint
1. Write the handler in `server/<name>.js` (`export default async function handler(req, res)`).
2. Add one line to the route table in `api/public.js` (or `api/account.js` for signed-in endpoints) and one rewrite in `vercel.json` (`/api/<name>` to `/api/public?route=<name>`).
3. Run `npm test`. `tests/deploy.test.mjs` fails if the number of functions would pass 10, if an address the app calls has nothing behind it, if a rewrite points at a missing route, or if a module no longer loads.

Do **not** add a new file to `api/` for a small endpoint. A handler that needs its own settings (a raw body, a long time limit) can be a separate function: keep an eye on the count (the test warns at 10).

## If you move to Vercel Pro
The limit goes away, but nothing here needs undoing: the structure works on any plan.


## Moving to myscoutwave.com (from app.myscoutwave.com)

The code has no domain baked in apart from the link previews in `index.html` (already `https://myscoutwave.com`) and the redirect in `vercel.json` that sends anyone using the old `app.` address to the same page on `myscoutwave.com`. Things to change outside the code, in this order:

1. **Vercel > Domains:** add `myscoutwave.com` (and `www.myscoutwave.com`, set to redirect to the bare domain). Keep `app.myscoutwave.com` added until people have moved, so its redirect keeps working.
2. **Environment variable:** `SITE_URL=https://myscoutwave.com`, then redeploy (canonical links, sitemap and link previews use it).
3. **Supabase > Authentication > URL Configuration:** set **Site URL** to `https://myscoutwave.com` and add `https://myscoutwave.com/**` to **Redirect URLs** (keep the old one for a while). Sign-in, sign-up confirmation and password-reset emails send people to these addresses.
4. **Google sign-in** (if on): in Google Cloud > Credentials add `https://myscoutwave.com` as an authorised JavaScript origin. The redirect URI stays the Supabase one.
5. **Webhooks:** Paystack and Polar do not follow redirects reliably, so change them yourself: `https://myscoutwave.com/api/paystack-webhook` and `https://myscoutwave.com/api/polar-webhook`.
6. **Outside scheduler** (cron-job.org or similar, if you use one): change the URL to `https://myscoutwave.com/api/cron?...`.
7. **Search Console:** add the new domain, submit `https://myscoutwave.com/sitemap.xml`, and use "Change of address" if you had the old one verified.
8. **Install and sign-in:** a home-screen install and a signed-in session belong to one address, so people on the old address sign in again on the new one and re-add it to the home screen. Local favourites and settings stay on the old address's storage.
