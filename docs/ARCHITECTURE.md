# Where things go

| Folder | Holds | Rule |
|---|---|---|
| `src/components` | Screens and UI pieces | One screen per file; load screens with `lazyScreen` |
| `src/api` | Browser calls to our server | Screens don't call `fetch` directly |
| `src/utils` | Small shared helpers | No screen or store imports |
| `src/predictions` | Model and prediction loading | |
| `server` | Public endpoints behind routers in `api` | Keeps within Vercel's function limit |
| `api` | Vercel functions; `_name.js` files are shared code | Secrets are read only here and in `server` |
| `mingt-t` | Admin | Never cached |
| `tests` | `npm test` | Add a test with every bug fix |

## Before every deploy
1. `node scripts/build-shell.mjs` (module preloads and offline cache version)
2. `npm test`

## Next steps as the app grows
`src/App.js`, `mingt-t/admin.js` and `src/styles/theme.css` are the largest files. Split them one feature at a time, with tests passing after each move.

## Prediction jobs

`api/_predict.js` re-exports the code in `api/_jobs/`: `football.js` (API client and request budget), `predict.js`, `grade.js`, `odds.js`, `notes.js`.
