import assert from "node:assert/strict";
const { renderPage } = await import("../api/_seoPages.js");
const page = async (p) => (await renderPage(p, "https://example.com")).html;
for (const [path, words] of [["/about", "How our predictions work"], ["/privacy-policy", "What we collect"], ["/terms-of-use", "Acceptable use"], ["/help-centre", "FAQPage"], ["/contact-us", "mailto:"], ["/leagues", 'href="/league/']]) {
  const html = await page(path);
  assert.ok(html.includes(words), path);
  assert.equal(html.match(/<h1>/g).length, 1, path);
}
console.log("ok  the fixed pages give search engines their real content");
