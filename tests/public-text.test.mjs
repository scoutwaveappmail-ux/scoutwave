import assert from "node:assert/strict";
import { publicText } from "../src/utils/errors.js";
import { faqItems } from "../src/data/faq.js";
import * as legal from "../src/legalContent.js";
const STACK = /supabase|vercel|formspree|api-?football|api-?sports|goal[ -]?api|kickoff ?api|highlightly|poisson/i;
for (const name of ["GOAL API limit", "KickoffAPI failed", "Highlightly refused", "Supabase down"]) assert.equal(publicText(name, "x"), "x", name);
assert.ok(!STACK.test(JSON.stringify([faqItems, legal])), "public pages name no technology");
console.log("ok  public messages and pages don't name the technology behind the app");
