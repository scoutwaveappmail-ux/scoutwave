// The market sort under the status chips on the Games list: one row that swipes sideways.
import { h, text } from "../utils/h.js";
import { MARKETS } from "../predictions/markets.js";

let swiped = 0; // kept so a redraw of the screen does not send the row back to the start

export function fillMarketBar(holder, { selected, onSelect }) {
  const bar = h("div", { className: "status-chips market-filter", role: "group", "aria-label": "Prediction market" });
  const note = h("p", { className: "market-note", role: "status" });
  const explain = () => {
    const none = MARKETS.find((m) => m.id === selected())?.none;
    note.textContent = none ? none + " The likely score is still shown." : "";
    note.hidden = !none;
  };
  // Brings the chip fully into view by moving the row only, never the page.
  const reveal = (button, behavior) => {
    const room = 16, left = button.offsetLeft - bar.offsetLeft, right = left + button.offsetWidth;
    if (left - room < bar.scrollLeft) bar.scrollTo?.({ left: left - room, behavior });
    else if (right + room > bar.scrollLeft + bar.clientWidth) bar.scrollTo?.({ left: right + room - bar.clientWidth, behavior });
  };
  const buttons = MARKETS.map(({ id, label }) => {
    const button = text("button", { type: "button", "aria-pressed": String(selected() === id) }, label);
    button.addEventListener("click", () => {
      onSelect(id);
      buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(MARKETS[i].id === id)));
      explain();
      reveal(button, "smooth");
    });
    return button;
  });
  bar.append(...buttons);
  bar.addEventListener("scroll", () => { swiped = bar.scrollLeft; }, { passive: true });
  explain();
  holder.append(bar, note);
  window.requestAnimationFrame?.(() => {
    bar.scrollLeft = swiped;
    reveal(buttons[MARKETS.findIndex((m) => m.id === selected())], "auto");
  });
}
