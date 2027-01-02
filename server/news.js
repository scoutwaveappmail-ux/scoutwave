// Serverless proxy for TheNewsAPI (https://www.thenewsapi.com). The token stays
// on the server: set NEWS_ACCESS in the Vercel project environment variables.
//
// GET /api/news?page=1  ->  { articles: [...], page, found, limit }

import { noteQuota } from "../api/_quota.js";
import { sb } from "../api/_admin.js";
import { q } from "../api/_query.js";
import { tagQuery } from "../src/newsTags.js";
import crypto from "node:crypto";
import { safeUrl } from "../src/utils/safeUrl.js";
import { isProviderId } from "../src/newsArticle.js";
import { classifyText, recordServiceError } from "../api/_errors.js";

const API_URL = "https://api.thenewsapi.com/v1/news/all";

// Football-only: sports category plus a keyword query. Plain "football" alone
// pulls in a lot of American football, so lead with the soccer terms and fall
// back to the broad word only if that comes back empty.
const PRIMARY_QUERY = 'soccer | "premier league" | "champions league" | "la liga" | "serie a" | bundesliga';
// Everything from the provider is untrusted text: lengths are capped, links must be plain https/http
// (never "javascript:" or "data:"), and images https only. The app also checks again when it renders.
// Some feeds send the words "null" or "undefined" where they have nothing.
const real = (v) => (/^\s*(null|undefined)?\s*$/i.test(String(v ?? "")) ? "" : String(v));

const cap = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function cleanArticle(item) {
  if (!item || typeof item !== "object") return null;
  const url = safeUrl(String(item.url || ""), { httpsOnly: false });
  if (!url || /^(\/|#|\?|mailto:|tel:)/i.test(url) || !item.title) return null;
  return {
    // The provider's own id when it has one, otherwise a stable fingerprint of the link, so the same story
    // always has the same address in our app.
    id: isProviderId(String(item.uuid || "").toLowerCase()) ? String(item.uuid).toLowerCase() : crypto.createHash("sha1").update(url).digest("hex").slice(0, 32),
    title: cap(item.title, 240),
    description: cap(real(item.description) || real(item.snippet), 600),
    url,
    image: safeUrl(String(item.image_url || ""), { image: true, httpsOnly: true }),
    source: cap(real(item.source), 80),
    publishedAt: item.published_at && !Number.isNaN(Date.parse(item.published_at)) ? new Date(item.published_at).toISOString() : "",
  };
}

// The provider allows 25 requests a day, so visitors never call it. Stories are kept in Supabase (api_cache) and
// topped up by this server at most once an hour, never more than 24 times in a UTC day.
const KEY = "news:feed", EVERY_MS = 60 * 60_000, DAILY_MAX = 24, KEEP = 200, PER_PAGE = 10;

async function readRow() {
  const rows = await sb(`/rest/v1/api_cache?key=eq.${q.text(KEY)}&select=data,fetched_at&limit=1`);
  return rows?.[0] || null;
}

async function refreshed() {
  let row = await readRow();
  if (!row) {
    await sb("/rest/v1/api_cache?on_conflict=key", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=minimal" }, body: [{ key: KEY, data: {}, fetched_at: new Date(0).toISOString() }] });
    row = await readRow();
  }
  const items = row?.data?.articles || [];
  const token = String(process.env.NEWS_ACCESS || "").trim();
  const now = new Date(), day = now.toISOString().slice(0, 10);
  const used = row?.data?.day === day ? row.data.used : 0;
  if (!row || !token || used >= DAILY_MAX || now - Date.parse(row.fetched_at) < EVERY_MS) return items;

  // Claim this refresh first: only the instance whose update matches the old time may call the provider.
  const save = (articles, at) => sb(`/rest/v1/api_cache?key=eq.${q.text(KEY)}&fetched_at=eq.${encodeURIComponent(at)}`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: { data: { articles, day, used: used + 1 }, fetched_at: now.toISOString() } });
  const claimed = await save(items, row.fetched_at);
  if (!claimed?.length) return items;
  try {
    const params = new URLSearchParams({ api_token: token, search: PRIMARY_QUERY, categories: "sports", language: "en", sort: "published_at" });
    const response = await fetch(API_URL + "?" + params, { headers: { Accept: "application/json" } });
    const data = await response.json().catch(() => null);
    await noteQuota("news", response.status === 402 ? 0 : response.headers?.get?.("x-usagelimit-remaining"), response.headers?.get?.("x-usagelimit-limit"));
    if (!response.ok) {
      const why = classifyText(data?.error?.message || data?.error?.code, response.status);
      await recordServiceError("news", why.kind, "news/all", why.text, response.status);
      return items;
    }
    const byId = new Map(items.map((a) => [a.id, a]));
    for (const a of (data?.data || []).map(cleanArticle).filter(Boolean)) byId.set(a.id, a);
    const merged = [...byId.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, KEEP);
    await save(merged, claimed[0].fetched_at);
    return merged;
  } catch (error) {
    await recordServiceError("news", "network", "news/all", String(error?.message || error), null);
    return items;
  }
}

const first = (v) => String((Array.isArray(v) ? v[0] : v) || "");

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const id = first(req.query?.id).toLowerCase();
  const tag = first(req.query?.tag);
  const search = tag ? tagQuery(tag) : null;
  if (tag && !search) return res.status(400).json({ error: "Bad request.", code: "NEWS_BAD_TAG" });
  try {
    let items = await refreshed();
    if (!items.length) return res.status(503).json({ error: "News is unavailable right now.", code: "NEWS_UNAVAILABLE" });
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800");
    if (id) {
      const article = items.find((a) => a.id === id);
      return article ? res.status(200).json({ article }) : res.status(404).json({ error: "Story not found.", code: "NEWS_NOT_FOUND" });
    }
    if (search) {
      const terms = search.toLowerCase().split("|").map((t) => t.replace(/["()+*]/g, "").trim()).filter(Boolean);
      items = items.filter((a) => terms.some((t) => (a.title + " " + a.description).toLowerCase().includes(t)));
    }
    const page = Math.max(1, parseInt(first(req.query?.page), 10) || 1);
    return res.status(200).json({ articles: items.slice((page - 1) * PER_PAGE, page * PER_PAGE), page, tag: tag || null, found: items.length, limit: PER_PAGE });
  } catch (error) {
    await recordServiceError("news", "network", "news/store", String(error?.message || error), null);
    return res.status(502).json({ error: "News is unavailable right now.", code: "NEWS_NETWORK_ERROR" });
  }
}

// The latest stored stories, for the sitemap and the RSS feed.
export async function latestArticles() {
  try { return (await refreshed()).slice(0, PER_PAGE); } catch { return []; }
}
