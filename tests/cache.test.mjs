import assert from "node:assert/strict";
import fs from "node:fs";
import { cacheVersion, root } from "../scripts/cache-version.mjs";

const sw = fs.readFileSync(root + "/sw.js", "utf8");
assert.ok(sw.includes(`"${cacheVersion()}"`), "files changed since the last build: run  node scripts/build-shell.mjs");
assert.ok(/CODE_TIMEOUT_MS/.test(sw) && !/if \(hit\) \{[^}]*return hit/.test(sw), "code must be network first");
console.log("ok  the offline cache matches the files and code is network first");
