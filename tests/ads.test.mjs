// Run with:  node tests/ads.test.mjs   (no network)
// Adsterra units: the app's list and the ad frame's list must match, the frame must be locked down,
// and the rest of the app's page policy must stay strict.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
const root = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const { AD_UNITS, pickUnit, isAdKey, frameUrl } = await import("../src/ads.js");

await test("six units, each with a 32-character key and the size Adsterra sells it as", () => {
  const sizes = Object.values(AD_UNITS).map((u) => `${u.w}x${u.h}`).sort();
  assert.deepEqual(sizes, ["160x300", "160x600", "300x250", "320x50", "468x60", "728x90"]);
  for (const u of Object.values(AD_UNITS)) assert.match(u.key, /^[a-f0-9]{32}$/);
  assert.equal(new Set(Object.values(AD_UNITS).map((u) => u.key)).size, 6);
});
await test("the right size is picked for the room there is", () => {
  assert.equal(pickUnit("banner", 800).w, 728);
  assert.equal(pickUnit("banner", 728).w, 728);
  assert.equal(pickUnit("banner", 600).w, 468);
  assert.equal(pickUnit("banner", 360).w, 320);
  assert.equal(pickUnit("banner", 319), null, "never wider than its space");
  assert.equal(pickUnit("rect", 400).h, 250);
  assert.equal(pickUnit("rect", 299), null);
  assert.ok(isAdKey(AD_UNITS.rect300.key) && !isAdKey("x") && !isAdKey(undefined));
  assert.equal(frameUrl(AD_UNITS.rect300), "https://ads.myscoutwave.com/ads/frame.html?k=" + AD_UNITS.rect300.key);
});
await test("the ad frame accepts exactly the app's units, at the same sizes", () => {
  const src = read("ads/frame.js");
  const table = Object.fromEntries([...src.matchAll(/"([a-f0-9]{32})":\s*\[(\d+),\s*(\d+)\]/g)].map((m) => [m[1], [+m[2], +m[3]]]));
  const app = Object.fromEntries(Object.values(AD_UNITS).map((u) => [u.key, [u.w, u.h]]));
  assert.deepEqual(table, app);
  assert.ok(src.includes("hasOwnProperty.call(UNITS, key)"), "unknown keys are refused");
  assert.ok(src.includes("https://czernik.org/22/"), "the script comes from Adsterra's host only");
  assert.ok(!/innerHTML|document\.write|eval\(/.test(src));
});
await test("the ad component sandboxes every frame: no top navigation", () => {
  const src = read("src/components/AdSlot.js");
  const sandbox = src.match(/const SANDBOX = "([^"]+)"/)[1].split(" ");
  assert.deepEqual(sandbox.sort(), ["allow-popups", "allow-popups-to-escape-sandbox", "allow-same-origin", "allow-scripts"]);
  assert.ok(!/allow-top-navigation/.test(src));
});
await test("only the ad frame is allowed to run third-party script; the app's own policy stays strict", () => {
  const vercel = JSON.parse(read("vercel.json"));
  const cspOf = (rule) => rule.headers.find((x) => x.key === "Content-Security-Policy").value;
  const adRule = vercel.headers.find((x) => x.source === "/ads/(.*)");
  assert.ok(adRule, "the ad frame has its own header rule");
  const adCsp = cspOf(adRule);
  assert.ok(/frame-ancestors 'self' https:\/\/myscoutwave\.com/.test(adCsp) && /default-src 'none'/.test(adCsp));
  assert.ok(!adRule.headers.some((x) => x.key === "X-Frame-Options"), "it would block the ad frame");
  assert.ok(/(^|; )sandbox [^;]*allow-scripts/.test(adCsp) && !adCsp.includes("allow-same-origin"), "opened directly, the frame still can't reach the app's storage");
  const appRule = vercel.headers.find((x) => x.source === "/((?!mingt-t|ads/).*)");
  const appCsp = cspOf(appRule);
  assert.ok(!/unsafe-inline|unsafe-eval|czernik|adsterra/.test(appCsp), "ad hosts and unsafe-* never reach the app's page");
  assert.ok(appRule.headers.some((x) => x.key === "X-Frame-Options" && x.value === "DENY"), "nobody else may frame the app");
  const policies = vercel.headers.filter((x) => x.headers.some((y) => y.key === "Content-Security-Policy")).map((x) => x.source);
  assert.deepEqual(policies.sort(), ["/((?!mingt-t|ads/).*)", "/ads/(.*)", "/ads/(.*)", "/mingt-t(.*)"].sort(), "exactly one policy applies to each area, so none can tighten the ad frame");
});
await test("the ad frame page is static, never cached by the service worker, and has no inline script", () => {
  const html = read("ads/frame.html");
  for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) assert.ok(/\bsrc=/.test(attrs) && body.trim() === "");
  assert.ok(read("sw.js").includes('url.pathname.startsWith("/ads/")'));
});
await test("ads are on by default, switchable from the admin, and hidden for Premium", async () => {
  assert.equal((await import("../src/features.js")).FEATURE_DEFAULTS.ads, true);
  const { validateConfig, KNOWN_FLAGS } = await import("../api/_admin.js");
  assert.ok(KNOWN_FLAGS.includes("ads"));
  assert.equal(validateConfig({ flags: { ads: false } }).flags.ads, false);
  assert.ok(/!\(isVip && \(isPro \|\| isProPlus\)\)/.test(read("src/components/AdSlot.js")));
});
await test("the privacy policy tells people about the ad network", async () => {
  const { PRIVACY_SECTIONS } = await import("../src/legalContent.js");
  const all = JSON.stringify(PRIVACY_SECTIONS);
  assert.ok(/Adsterra/.test(all));
  assert.ok(!/No advertising trackers|do not use advertising or cross-site tracking cookies/.test(all), "the old no-ads claims are gone");
});
console.log(passed + " passed");
