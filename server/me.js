// The signed-in person's Premium status, coins and unlocks.
// GET with  Authorization: Bearer <their Supabase access token>.
import { HttpError, allowedAdminEmails } from "../api/_admin.js";
import { verifyUser, getRow, effective, paidTiers } from "../api/_account.js";
import { mcpKey, hasMcpAccess } from "../api/_mcpKey.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const user = await verifyUser(req);
    if (req.query?.check === "admin") {
      return res.status(200).json({ isAdmin: !!user.email && (await allowedAdminEmails()).includes(user.email.toLowerCase()) });
    }
    if (req.query?.check === "mcp") {
      const key = (await hasMcpAccess(user.id)) ? mcpKey(user.id) : null;
      if (!key) return res.status(403).json({ error: "The MCP connector is for Scoutwave Pro and Pro Plus." });
      return res.status(200).json({ key });
    }
    const account = effective(await getRow(user.id));
    // Left out if it can't be read, so the app keeps what it knew.
    const tiers = account.isVip ? await paidTiers(user.id).catch(() => ({})) : { pro: false, proPlus: false };
    return res.status(200).json({ ...account, ...tiers });
  } catch (error) {
    if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
    console.error("me failed:", error?.message || error);
    return res.status(500).json({ error: "Something went wrong." });
  }
}
