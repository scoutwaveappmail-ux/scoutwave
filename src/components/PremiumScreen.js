import { h, text } from "../utils/h.js";
import { PLANS, naira, YEARLY_DISCOUNT } from "../plans.js";
import { PageHeader } from "./PageHeader.js";
import { VerifiedBadge, badgeTier } from "./VerifiedBadge.js";
import { McpConnect } from "./McpConnect.js";

// Pro and Pro Plus add the Water theme and AI assistant access (MCP) to what Lite has.
const PLAN_BADGE={lite:["blue","Blue"],pro:["red","Red"],plus:["gold","Gold"]};
const FEATURES=["Every match prediction","Slip Generator","Full odds comparison"];
const PRO_FEATURES=["Water theme","AI assistant access (MCP)"]; // not in Lite
const PRO_PLANS=["pro","plus"];
// The assistants the MCP link works in, shown as a stack beside that feature.
const AI_APPS=[["chatgpt","ChatGPT"],["claude","Claude"],["gemini","Gemini"],["cursor","Cursor"]];
const mcpLine=f=>h("li",{className:"plan-mcp-line"},[text("span",{},f),h("span",{className:"plan-ai-stack",role:"img","aria-label":"Works with "+AI_APPS.map(a=>a[1]).join(", ")},AI_APPS.map(([id])=>h("img",{src:"/src/assets/ai/"+id+".png",alt:"",width:18,height:18,decoding:"async"})))]);
const badgeLine=p=>{const[tier,colour]=PLAN_BADGE[p.id];return h("li",{className:"plan-badge-line"},[text("span",{},colour+" verification tick"),h("span",{className:"plan-badge"},[VerifiedBadge({size:18,tier})])]);};
export function PremiumScreen({isVip,isPro,isProPlus,live,onSubscribe,onOpenThemes,onBack}){
 // Lite members keep their membership card and can still buy up to Pro or Pro Plus.
 const lite=isVip&&!isPro&&!isProPlus;
 const plans=lite?PLANS.filter(p=>PRO_PLANS.includes(p.id)):PLANS;
 const member=()=>[
  h("section",{className:"premium-success"},[
   h("div",{className:"premium-success-icon"},[h("i",{"data-lucide":"gem"})]),
   text("span",{className:"section-kicker"},"Membership active"),
   text("h1",{},"You're a VIP member"),
   text("p",{},"Every prediction is unlocked on this account.")
  ]),
  h("section",{className:"settings-list card premium-perks"},[
   h("div",{className:"settings-row"},[
    h("div",{className:"settings-icon verified-icon tier-"+badgeTier({isPro,isProPlus})},[h("i",{"data-lucide":"badge-check"})]),
    h("div",{className:"settings-copy"},[h("strong",{className:"premium-perk-title"},[text("span",{},"Verified badge"),VerifiedBadge({size:16,tier:badgeTier({isPro,isProPlus})})]),text("span",{},"Shown next to your name on your profile.")])
   ]),
   isPro||isProPlus?h("button",{type:"button",className:"settings-row premium-perk-link",onClick:onOpenThemes},[
    h("div",{className:"settings-icon water-icon"},[h("i",{"data-lucide":"droplet"})]),
    h("div",{className:"settings-copy"},[text("strong",{},"Water theme"),text("span",{},"Ripples and droplets on your tab bar. Tap to apply it.")]),
    h("i",{className:"profile-chevron","data-lucide":"chevron-right"})
   ]):null
  ]),
  isPro||isProPlus?McpConnect():null
 ];
 if(isVip&&!lite)return h("main",{className:"screen premium-screen"},[PageHeader({title:"Premium",onBack}),...member()]);
 let period="month";
 const list=h("section",{className:"plan-list","aria-label":"Plans, swipe to compare"});
 const dots=plans.map((p,i)=>h("button",{type:"button","aria-label":"Show "+p.name,className:i?"":"active",onClick:()=>{const c=list.children[i];list.scrollTo({left:c.offsetLeft-(list.clientWidth-c.offsetWidth)/2,behavior:"smooth"});}}));
 // The dot follows whichever card is nearest the middle.
 list.addEventListener("scroll",()=>{const mid=list.scrollLeft+list.clientWidth/2;const gaps=[...list.children].map(c=>Math.abs(c.offsetLeft+c.offsetWidth/2-mid));const at=gaps.indexOf(Math.min(...gaps));dots.forEach((d,i)=>d.className=i===at?"active":"");},{passive:true});
 const paint=()=>{const left=list.scrollLeft;list.replaceChildren(...plans.map(p=>h("article",{className:"plan-tier tier-"+p.id},[
  text("h2",{className:"plan-name"},p.name),
  h("div",{className:"plan-price"},[text("strong",{},naira(p[period])),text("small",{},"per "+period)]),
  period==="year"?text("small",{className:"plan-save"},"Save "+naira(YEARLY_DISCOUNT)+", about "+naira(Math.round(p.year/12))+" a month"):null,
  h("ul",{className:"plan-features"},[...FEATURES.map(f=>text("li",{},f)),...(PRO_PLANS.includes(p.id)?["No ads",...PRO_FEATURES].map(f=>f.endsWith("(MCP)")?mcpLine(f):text("li",{},f)):[text("li",{className:"plan-ads"},"Includes ads")]),badgeLine(p)]),
  h("button",{type:"button",className:"plan-choose",onClick:()=>onSubscribe(p.id+({week:":1w",month:":1m",year:":1y"})[period])},[document.createTextNode("Choose "+p.name.replace("Scoutwave ",""))])
 ])));list.scrollLeft=left;};
 const tabs=["week","month","year"].map(id=>h("button",{type:"button",role:"radio","aria-checked":String(id===period),className:id===period?"active":"",onClick:()=>{period=id;tabs.forEach((b,i)=>{const on=["week","month","year"][i]===id;b.className=on?"active":"";b.setAttribute("aria-checked",String(on));});paint();}},({week:"Weekly",month:"Monthly",year:"Yearly"})[id]));
 paint();
 return h("main",{className:"screen premium-screen"},[
  PageHeader({title:"Premium",onBack}),
  ...(lite?member().filter(Boolean):[]),
  h("section",{className:"premium-hero"},lite?[
   text("h1",{},"Upgrade your plan"),
   text("p",{},"Pro and Pro Plus remove ads and add the Water theme and AI assistant access.")
  ]:[
   text("span",{className:"section-kicker"},"Scoutwave Premium"),
   text("h1",{},"Unlock every prediction"),
   text("p",{},"Premium shows every pick in full, compares odds across bookmakers and tracks how the model performs.")
  ]),
  h("div",{className:"seg plan-period",role:"radiogroup","aria-label":"Billing period"},tabs),
  list,
  h("div",{className:"plan-dots"},dots),
  text("p",{className:"prototype-note"},live?"Secure checkout by Paystack. Premium is added to your account as soon as the payment clears.":"Sign in to buy Premium.")
 ]);
}
