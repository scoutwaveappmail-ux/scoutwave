// Run with:  node tests/deploy.test.mjs
// Guards the deployment: Vercel's free (Hobby) plan allows at most 12 serverless functions, and every
// non-underscore file in api/ is one. Past that limit the whole deployment fails.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
Object.assign(process.env, { SUPABASE_SERVICE_ROLE_KEY: "k" });
const root = path.resolve(import.meta.dirname, "..");
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const vercel = JSON.parse(read("vercel.json"));
const LIMIT = 12, HEADROOM = 2;

// everything under api/ that Vercel would turn into a function (underscore-prefixed files and folders are ignored)
const functions = (dir = "api") => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => {
  if (e.name.startsWith("_") || e.name.startsWith(".")) return [];
  const p = path.join(dir, e.name);
  return e.isDirectory() ? functions(p) : /\.(js|mjs|cjs|ts)$/.test(e.name) ? [p] : [];
});

// which names a rewrite like "/api/:route(a|b|c)" covers
const covered = new Set(vercel.rewrites.flatMap((r) => { const m = r.source.match(/^\/api\/:route\(([^)]+)\)$/); return m ? m[1].split("|") : []; }));
const direct = new Set(functions().map((f) => path.basename(f).replace(/\.[a-z]+$/, "")));
const route = (p) => { const n = p.replace(/^\/api\//, ""); return direct.has(n) || covered.has(n) ? n : null; };

await test("the backend runs on Vercel: within the function limit, no stale ignore rules, long jobs get a longer limit", () => {
  assert.ok(functions().length <= LIMIT - HEADROOM, `${functions().length} functions, the plan allows ${LIMIT}`);
  const ignore = read(".vercelignore").split("\n");
  for (const dir of ["/api/", "/server/"]) assert.ok(!ignore.includes(dir), dir + " must be uploaded, the backend needs it");
  assert.ok(ignore.includes("/supabase/"));
  for (const [file, cfg] of Object.entries(vercel.functions || {})) { assert.ok(fs.existsSync(path.join(root, file)), file); assert.ok(cfg.maxDuration <= 300, file); }
  assert.ok((vercel.functions?.["api/cron.js"]?.maxDuration || 0) >= 300, "the scheduled jobs need the 300 s limit");
  assert.ok(!JSON.stringify(vercel.rewrites).includes("supabase.co"), "no rewrite may still point at Supabase");
});
await test("every address the app or admin calls is a function or is rewritten to one", () => {
  const called = new Set(["cron", "paystack-webhook"]);
  const scan = (dir) => { for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) scan(p); else if (p.endsWith(".js")) for (const m of read(p).matchAll(/["'`]\/api\/([a-z][a-z-]*)/g)) called.add(m[1]); } };
  scan("src"); scan("mingt-t"); for (const m of read("sw.js").matchAll(/["'`]\/api\/([a-z][a-z-]*)/g)) called.add(m[1]);
  assert.deepEqual([...called].filter((n) => !route("/api/" + n)), []);
});
await test("every route in public.js and account.js has a rewrite that reaches it", () => {
  for (const file of ["public", "account"]) for (const m of read(`api/${file}.js`).matchAll(/^\s+"?([a-z-]+)"?:\s*\(\)\s*=>\s*import/gm)) {
    assert.ok(covered.has(m[1]), `${file}.js route ${m[1]} has no /api/:route(...) rewrite`);
    assert.ok(vercel.rewrites.some((r) => r.source.includes(m[1]) && r.destination === `/api/${file}?route=:route`), `${m[1]} points at the wrong entry`);
  }
});
await test("every lazily loaded route exists in server/ and exports a handler", async () => {
  for (const entry of ["public", "account", "seo"]) {
    const src = read(`api/${entry}.js`);
    for (const m of src.matchAll(/import\("(\.\.\/server\/[a-z-]+\.js)"\)/g)) {
      assert.ok(fs.existsSync(path.join(root, "api", m[1])), m[1]);
      assert.equal(typeof (await import(path.join(root, "api", m[1]))).default, "function", m[1]);
    }
  }
});
await test("the entry points dispatch to the right handler, hide the routing parameter, and refuse unknown routes", async () => {
  const run = async (file, query, method = "GET", extra = {}) => { const out = { headers: {} }; const res = { setHeader(k, v) { out.headers[k] = v; }, status(c) { out.code = c; return this; }, json(b) { out.body = b; return this; }, send(b) { out.body = b; return this; }, end() { return this; } }; await (await import(path.join(root, "api", file))).default({ method, query, headers: { host: "x.test" }, ...extra }, res); return out; };
  assert.equal((await run("public.js", { route: "nope" })).code, 404); assert.equal((await run("public.js", {})).code, 404); assert.equal((await run("public.js", { route: "__proto__" })).code, 404); assert.equal((await run("public.js", { route: "constructor" })).code, 404);
  assert.equal((await run("account.js", { route: "nope" })).code, 404); assert.equal((await run("account.js", { route: "toString" })).code, 404);
  const predictions = await run("public.js", { route: "predictions" }); assert.equal(predictions.code, 400); assert.equal(predictions.body.error, "Bad request."); // reached the handler
  assert.equal((await run("public.js", { route: "usage" }, "GET")).code, 405); // usage accepts POST only
  assert.equal((await run("public.js", { route: "csp-report" }, "GET")).code, 405);
  assert.equal((await run("seo.js", { doc: "nope" })).code, 404);
  const robots = await run("seo.js", { doc: "robots" }); assert.equal(robots.code, 200); assert.match(robots.body, /Sitemap: https:\/\/x\.test\/sitemap\.xml/);
  const llms = await run("seo.js", { doc: "llms" }); assert.equal(llms.code, 200); assert.match(llms.body, /^# /);
  assert.notEqual((await run("account.js", { route: "me" })).code, 404); // reached (it answers 401 without a sign-in)
});
await test("every module in api/ and server/ loads (no broken import path after a move)", async () => {
  for (const dir of ["api", "server"]) for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith(".js"))) {
    const mod = await import(path.join(root, dir, f));
    if (!f.startsWith("_")) assert.equal(typeof mod.default, "function", `${dir}/${f} has no handler`);
  }
});
await test("the payment webhook keeps its raw-body setting", () => {
  assert.match(read("api/paystack-webhook.js"), /bodyParser:\s*false/);
});
console.log(`\n${passed} tests passed`);
