import { h, text } from "./h.js";
import { PageHeader } from "../components/PageHeader.js";
import { skeletonFor } from "../components/SkeletonPresets.js";
import { safeMessage } from "./errors.js";

export function createAsyncPage({ title, onBack, fetchData, renderBody, notFoundMessage = "Not found.", action = null }) {
  const container = h("main", { className: "screen async-detail-screen" });
  container.appendChild(PageHeader({ title, onBack, action }));

  const body = h("div", { className: "async-page-body" });
  container.appendChild(body);
  body.setAttribute("aria-busy", "true");
  body.appendChild(skeletonFor("overview"));

  const load = () => fetchData().then((result) => {
    body.innerHTML = "";
    body.removeAttribute("aria-busy");
    if (!result) {
      body.appendChild(text("div", { className: "async-empty-state" }, notFoundMessage));
      return;
    }
    renderBody(body, result);
  }).catch((err) => {
    body.innerHTML = "";
    body.removeAttribute("aria-busy");
    const message = navigator.onLine === false ? "You're offline. Reconnect and try again." : safeMessage(err, "Couldn't load — check your connection.");
    body.appendChild(h("div", { className: "async-error-state", role: "alert" }, [
      text("p", {}, message),
      h("button", { type: "button", className: "secondary-button", onClick: () => {
        body.replaceChildren(skeletonFor("overview"));
        body.setAttribute("aria-busy", "true");
        load();
      } }, "Try again"),
    ]));
  });
  load();

  return container;
}
