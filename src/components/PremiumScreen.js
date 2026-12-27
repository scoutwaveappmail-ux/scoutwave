import { h, text } from "../utils/h.js";
import { PLANS, naira, YEARLY_DISCOUNT } from "../plans.js";
import { PageHeader } from "./PageHeader.js";
import { VerifiedBadge } from "../utils/ui.js";

const BENEFITS=["Match winner predictions","Full odds comparison","Tracked accuracy by market","Exclusive Water theme","Verified badge on your profile"];
export function PremiumScreen({isVip,live,onSubscribe,onOpenThemes,onBack}){
 if(isVip)return h("main",{className:"screen premium-screen"},[
  PageHeader({title:"Premium",onBack}),
  h("section",{className:"premium-success"},[
   h("div",{className:"premium-success-icon"},[h("i",{"data-lucide":"gem"})]),
   text("span",{className:"section-kicker"},"Membership active"),
   text("h1",{},"You're a VIP member"),
   text("p",{},"Every prediction is unlocked on this account.")
  ]),
  h("section",{className:"settings-list card premium-perks"},[
   h("div",{className:"settings-row"},[
    h("div",{className:"settings-icon verified-icon"},[h("i",{"data-lucide":"badge-check"})]),
    h("div",{className:"settings-copy"},[h("strong",{className:"premium-perk-title"},[text("span",{},"Verified badge"),VerifiedBadge({size:16})]),text("span",{},"Shown next to your name on your profile.")])
   ]),
   h("button",{type:"button",className:"settings-row premium-perk-link",onClick:onOpenThemes},[
    h("div",{className:"settings-icon water-icon"},[h("i",{"data-lucide":"droplet"})]),
    h("div",{className:"settings-copy"},[text("strong",{},"Water theme"),text("span",{},"Ripples and droplets on your tab bar. Tap to apply it.")]),
    h("i",{className:"profile-chevron","data-lucide":"chevron-right"})
   ])
  ])
 ]);
 let period="month";
 const list=h("section",{className:"plan-list","aria-live":"polite"});
 const paint=()=>list.replaceChildren(...PLANS.map(p=>h("button",{type:"button",className:"plan-card plan-row plan-tier",onClick:()=>onSubscribe(p.id+({week:":1w",month:":1m",year:":1y"})[period])},[
  h("span",{className:"plan-info"},[
   text("span",{className:"plan-name"},p.name),
   h("span",{className:"plan-price"},[text("strong",{},naira(p[period])),text("small",{},"per "+period)]),
   period==="year"?text("small",{className:"plan-save"},"Save "+naira(YEARLY_DISCOUNT)+" \u00b7 "+naira(Math.round(p.year/12))+"/mo"):null
  ]),
  text("span",{className:"plan-choose"},"Choose")
 ])));
 const tabs=["week","month","year"].map(id=>h("button",{type:"button",role:"radio","aria-checked":String(id===period),className:id===period?"active":"",onClick:()=>{period=id;tabs.forEach((b,i)=>{const on=["week","month","year"][i]===id;b.className=on?"active":"";b.setAttribute("aria-checked",String(on));});paint();}},({week:"Weekly",month:"Monthly",year:"Yearly"})[id]));
 paint();
 return h("main",{className:"screen premium-screen"},[
  PageHeader({title:"Premium",onBack}),
  h("section",{className:"premium-hero"},[
   text("span",{className:"section-kicker"},"Scoutwave Premium"),
   text("h1",{},"Unlock every prediction"),
   text("p",{},"Premium shows every pick in full, compares odds across bookmakers and tracks how the model performs.")
  ]),
  h("div",{className:"seg plan-period",role:"radiogroup","aria-label":"Billing period"},tabs),
  list,
  h("h2",{className:"plan-heading"},[document.createTextNode("What you get")]),
  h("section",{className:"benefit-list card"},BENEFITS.map((item,i)=>h("div",{className:"benefit-row"},[
   text("strong",{},item),
   h("i",{"data-lucide":"check"})
  ]))),
  text("p",{className:"prototype-note"},live?"Secure checkout by Paystack. Premium is added to your account as soon as the payment clears.":"This is a prototype checkout; no real payment is processed.")
 ]);
}
