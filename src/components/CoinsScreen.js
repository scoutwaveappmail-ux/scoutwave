import { h, text } from "../utils/h.js";
import { PageHeader } from "./PageHeader.js";
import { COIN_PACKS, naira } from "../plans.js";

// Saving per coin compared with the smallest pack.
const saving=(t)=>Math.round((1-(t.price/t.coins)/(COIN_PACKS[0].price/COIN_PACKS[0].coins))*100);
export function CoinsScreen({coins,live,onBuy,onBack}){
 return h("main",{className:"screen coins-screen"},[
  PageHeader({title:"Coins",onBack}),
  h("section",{className:"coin-balance"},[
   text("span",{className:"section-kicker"},"Your balance"),
   h("div",{className:"coin-balance-value"},[h("span",{className:"coin-big-icon"},[h("i",{"data-lucide":"coins"})]),text("strong",{className:"mono"},coins)]),
   text("p",{},"Use coins to unlock individual premium tips.")
  ]),
  h("div",{className:"section-heading coins-heading"},[h("div",{},[text("span",{className:"section-kicker"},"Top up"),text("h2",{},"Choose a pack")])]),
  h("section",{className:"coin-grid"},COIN_PACKS.map(t=>h("button",{className:"coin-pack",onClick:()=>onBuy(t.coins)},[
   saving(t)>0?text("span",{className:"coin-badge"},"-"+saving(t)+"%"):null,
   h("span",{className:"coin-pack-icon"},[h("i",{"data-lucide":"coins"})]),
   text("strong",{className:"mono"},t.coins),
   text("small",{className:"mono"},naira(t.price)),
   text("span",{className:"coin-pack-action"},"Add coins")
  ]))),
  h("section",{className:"card coin-note"},[h("i",{"data-lucide":"info"}),text("span",{},live?"Secure checkout by Paystack. Coins are added to your account as soon as the payment clears.":"Prototype purchases only. No real payment is processed.")])
 ]);
}
