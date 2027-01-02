// The member's personal MCP connector link (Pro and Pro Plus). The server checks the plan before giving it out.
import { h, text } from "../utils/h.js";
import { getAccessToken } from "../api/supabase.js";
import { showToast } from "../toast.js";

export function McpConnect() {
  const field = h("input", { type: "text", readOnly: true, className: "mcp-link", "aria-label": "Your MCP connector link", onFocus: (e) => e.currentTarget.select() });
  field.hidden = true;
  const button = h("button", { type: "button", className: "secondary-button", onClick: async () => {
    button.disabled = true;
    try {
      const token = await getAccessToken();
      const res = await fetch("/api/me?check=mcp", { cache: "no-store", headers: { Authorization: "Bearer " + token } });
      const body = await res.json();
      if (!res.ok || !body.key) throw new Error();
      field.value = location.origin + "/mcp?key=" + body.key;
      field.hidden = false;
      try { await navigator.clipboard.writeText(field.value); showToast("Link copied", "success"); }
      catch { field.focus(); }
    } catch { showToast("Couldn't get your link. Try again shortly.", "error"); }
    button.disabled = false;
  } }, "Copy connector link");
  return h("section", { className: "card mcp-card" }, [
    text("strong", {}, "AI assistant access (MCP)"),
    text("p", {}, "Add this link as a connector in your AI assistant. It is personal to you, so don't share it."),
    button,
    field,
  ]);
}
