import assert from "node:assert/strict";
const { cleanUrl, isPublicIp, robotsBlocks, pageText } = await import("../api/_sources.js");
for (const bad of ["http://a.com", "https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://x.internal/", "https://u:p@a.com/", "nonsense"]) assert.throws(() => cleanUrl(bad), bad);
assert.equal(cleanUrl("https://example.com/news#top"), "https://example.com/news");
for (const ip of ["10.0.0.1", "169.254.169.254", "192.168.1.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.equal(isPublicIp(ip), false, ip);
assert.equal(isPublicIp("93.184.216.34"), true);
assert.equal(robotsBlocks("User-agent: *\nDisallow: /private", "/private/x"), true);
assert.equal(pageText("<script>x()</script><p>Team news</p>"), "Team news");
console.log("ok  sources: only public pages, robots rules honoured");
