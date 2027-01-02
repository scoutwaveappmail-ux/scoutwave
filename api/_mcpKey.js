// Personal MCP keys. The MCP server is for Scoutwave Pro and Pro Plus only.
// A key is the account id signed by the server, so nothing new is stored. The plan is checked each time the key is
// used, so access ends with the plan. Changing MCP_KEY_SECRET cancels every key.
import { createHmac, timingSafeEqual } from "node:crypto";
import { sb, env } from "./_admin.js";
import { q } from "./_query.js";
import { getRow, effective, paidTiers, isUuid } from "./_account.js";

const sign = (id) => {
  const secret = env("MCP_KEY_SECRET") || env("SUPABASE_SERVICE_ROLE_KEY");
  return secret ? createHmac("sha256", secret).update("scoutwave-mcp:" + id).digest("base64url") : "";
};

export const mcpKey = (userId) => { const s = sign(userId); return s ? `swm_${userId}.${s}` : null; };

// -> the account id the key was made for, or null
export function mcpKeyUser(key) {
  const m = /^swm_([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/i.exec(String(key || ""));
  if (!m || !isUuid(m[1])) return null;
  const want = Buffer.from(sign(m[1])), got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) ? m[1] : null;
}

// Active Premium on a Pro or Pro Plus purchase, on an account that still exists and isn't suspended.
export async function hasMcpAccess(userId) {
  if (!effective(await getRow(userId)).isVip) return false;
  const tiers = await paidTiers(userId);
  if (!tiers.pro && !tiers.proPlus) return false;
  const user = await sb(`/auth/v1/admin/users/${q.uuid(userId)}`);
  return !(user?.banned_until && new Date(user.banned_until).getTime() > Date.now());
}
