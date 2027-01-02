// Run with:  node tests/security-public.test.mjs   (no network)
// Internal files are not downloadable, and crawler pages don't hand out picks that Premium is meant to protect.
import assert from "node:assert/strict";
import fs from "node:fs";

const vercel = JSON.parse(fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const blocked = vercel.redirects.map((r) => r.source).join(" ");
for (const name of ["README.md", "PREDICTION_NOTES.md", ".env.example", ".gitignore", "/tools/", "/server/", "/scripts/", "/docs/", "/supabase/", "/tests/"]) assert.ok(blocked.includes(name), name + " must not be public");
const pages = fs.readFileSync(new URL("../api/_seoPages.js", import.meta.url), "utf8");
assert.match(pages, /serverEntitlements === true/);
assert.match(pages, /SEO_SHOW_PICKS"\) !== "0" && !paywalled/);
console.log("ok  internal files are blocked and paid picks stay private");
