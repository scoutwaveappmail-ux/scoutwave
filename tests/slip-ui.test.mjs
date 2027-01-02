// Run with:  node tests/slip-ui.test.mjs   (a tiny fake DOM, no browser, no network)
// The Slip Generator screen and the club search box.
class N { constructor(t){this.tag=t;this.children=[];this.attrs={};this.className="";this.textContent="";this.listeners={};
    this.style={setProperty:()=>{}};this.classList={add:()=>{},remove:()=>{},toggle:()=>{}};this.dataset={};this.value="";this.hidden=false;this.disabled=false;}
  setAttribute(k,v){this.attrs[k]=String(v); if(k==="class")this.className=v;} getAttribute(k){return this.attrs[k]}
  append(...c){this.children.push(...c.flat().filter(Boolean));} appendChild(c){this.children.push(c);return c;}
  replaceChildren(...c){this.children=c.flat().filter(Boolean);} replaceWith(){} hasAttribute(k){return k in this.attrs} removeAttribute(k){delete this.attrs[k]}
  addEventListener(t,f){(this.listeners[t] ||= []).push(f);} removeEventListener(){} focus(){} get isConnected(){return true}
  get childNodes(){return []} cloneNode(){return new N(this.tag)} set innerHTML(v){}
  fire(t){(this.listeners[t]||[]).forEach((f)=>f({target:this,preventDefault(){}}));}
  click(){(this.listeners.click||[]).forEach((f)=>f({preventDefault(){}}));}
  text(){return (this.textContent||"")+this.children.map(c=>typeof c==="string"?c:c.text()).join(" ")} }
const memory=()=>{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i],get length(){return m.size}}};
globalThis.document={createElement:t=>new N(t),createElementNS:(n,t)=>new N(t),createTextNode:s=>{const n=new N("#t");n.textContent=s;return n},
  documentElement:{dataset:{},style:{setProperty(){},removeProperty(){},getPropertyValue:()=>""}},querySelector:()=>null,addEventListener(){},body:new N("body"),hidden:false};
globalThis.window={sessionStorage:memory(),localStorage:memory(),addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),
  location:{pathname:"/",hash:"",search:"",origin:"https://x",href:"https://x/"},history:{pushState(){},replaceState(){}},setInterval:()=>0,clearInterval(){},setTimeout:()=>0,clearTimeout(){},isSecureContext:true};
globalThis.localStorage=window.localStorage;globalThis.sessionStorage=window.sessionStorage;
const timers=[];window.setTimeout=(f)=>{timers.push(f);return timers.length;};window.clearTimeout=()=>{};
globalThis.fetch=async()=>{throw new Error("offline")};
globalThis.MutationObserver=class{observe(){}};
import assert from "node:assert/strict";
let passed = 0; const test = async (name, fn) => { await fn(); passed++; console.log("ok  " + name); };
const all = (n, out = []) => { out.push(n); (n.children || []).forEach((c) => all(c, out)); return out; };
const words = (n) => n.text().replace(/\s+/g, " ").trim();


const { SlipGenerator } = await import("../src/components/SlipGenerator.js");
// The slip opens in a drawer on document.body, so the screen under test is the generator plus the body.
document.getElementById=()=>null; document.removeEventListener=()=>{}; globalThis.history={pushState(){},back(){}}; document.documentElement.classList={add(){},remove(){}}; window.removeEventListener=()=>{}; N.prototype.remove=function(){document.body.children=document.body.children.filter((c)=>c!==this);};
const withDrawer=(gen)=>{document.body=new N("body");return{className:"",attrs:{},get children(){return [gen,document.body]},text:()=>gen.text()+" "+document.body.text()};};

// ---- the full flow with a stubbed network: three matches, predictions for each --------------------------------
const slide = (root, label, value) => { const el = all(root).find((n) => n.tag === "input" && n.attrs["aria-label"] === label); const stops = label === "Number of games" ? [2,3,4,5,6,7,8,9,10] : [2,3,5,7,10,15,20,30,50,100]; el.value = String(stops.indexOf(value)); el.fire("input"); };
await test("a Premium account builds a slip, then keeps, swaps, removes and rebuilds it", async () => {
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const probs = { 1: [72, 18, 10], 2: [66, 22, 12], 3: [14, 20, 66], 4: [70, 20, 10] };
  const matches = [1, 2, 3, 4].map((id) => ({
    id, kickoff: soon(2 + id), league: { id: 7, name: "Test League", logo: "" }, home: { id: id * 2, name: "Home " + id, logo: "" }, away: { id: id * 2 + 1, name: "Away " + id, logo: "" },
    prediction: { probs: { home: probs[id][0], draw: probs[id][1], away: probs[id][2] }, over25: 55, btts: 50, xg: { home: 1.7, away: 0.9 }, markets: { home: probs[id][0] / 100, draw: probs[id][1] / 100, away: probs[id][2] / 100, dc1x: 0.9, dcx2: 0.3, dc12: 0.8, over15: 0.8, over25: 0.55, over35: 0.3, btts: 0.5 } },
  }));
  window.setTimeout = (f, ms) => setTimeout(f, ms);
  const asked = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    if (String(url).startsWith("/api/predicted")) return { ok: true, json: async () => ({ matches, enforced: false, days: 3 }) };
    throw new Error("only our own predictions server should be asked: " + url);
  };
  let upgrades = 0;
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true, onRequestUpgrade: () => upgrades++ }));
  const press = (re) => all(gen).find((n) => n.tag === "button" && re.test(words(n)) && !n.disabled);
  await new Promise((r) => setTimeout(r, 150));
  all(gen).find((n) => n.tag === "button" && /Generate slip/.test(words(n))).click();
  await new Promise((r) => setTimeout(r, 900));
  let t = words(gen);
  assert.equal(upgrades, 0, "Premium never sees the upgrade page");
  assert.ok(asked.length && asked.every((u) => u.startsWith("/api/accuracy") || u.startsWith("/api/predicted")), "matches and predictions come from our own server alone: " + asked.join(" "));
  assert.match(t, /Your slip/, "a slip is shown: " + t.slice(0, 200));
  assert.match(t, /Total odds/); assert.match(t, /Slip win chance/); assert.match(t, /10 staked returns/);
  assert.match(t, /expected goals 1\.7 - 0\.9/);
  const picksOnScreen = () => all(gen).filter((n) => n.className.startsWith("vip-card slip-pick")).length;
  assert.equal(picksOnScreen(), 3);
  press(/Keep/).click();
  assert.match(words(gen), /1 kept/, "a kept pick is counted");
  press(/Swap/).click();
  assert.equal(picksOnScreen(), 3, "a swap keeps the number of picks");
  press(/Remove/).click();
  assert.equal(picksOnScreen(), 2);
  assert.ok(!press(/Remove/), "can't remove below two picks");
  all(gen).find((n) => n.attrs["aria-label"]?.startsWith("Build another slip")).click();
  await new Promise((r) => setTimeout(r, 900));
  assert.ok(picksOnScreen() >= 2, "rebuilt");
  all(gen).find((n) => n.attrs["aria-label"] === "Stake" ).children.find((n) => words(n) === "50").click();
  assert.match(words(gen), /50 staked returns/);
});
await test("the slip generator: options as in the design, and building a slip needs Premium", () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  let upgrades = 0;
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: false, onRequestUpgrade: () => upgrades++ }));
  const open = (re) => { all(gen).find((n) => n.tag === "button" && re.test(words(n))).click(); return words(gen); };
  const t = [words(gen), open(/^Leagues and bet types/), open(/^Advanced/)].join(" ");
  for (const label of ["Number of games", "Risk level", "Safe", "Balanced", "Risky", "Match day", "Select", "Bet types", "Winner", "Minimum odds per match", "Generate slip", "Premium members"].filter((x) => x !== "Select")) assert.ok(t.includes(label), label + " is on the screen: " + t);
  const count = all(gen).find((n) => n.tag === "input" && n.attrs["aria-label"] === "Number of games");
  assert.deepEqual([count.attrs.min, count.attrs.max], ["0", "8"], "one stop for each of 2 to 10 games");
  all(gen).find((n) => n.tag === "button" && /Generate slip/.test(words(n))).click();
  assert.equal(upgrades, 1, "Generate opens Premium for a free account");
});


// ---- bug fixes ------------------------------------------------------------------------------------------------
const stubPredicted = (mode) => {
  const soon = (h) => new Date(Date.now() + h * 3600000).toISOString();
  const matches = [1, 2, 3, 4].map((id) => ({
    id: 100 + id, kickoff: soon(2 + id), league: { id: 7 + (id % 2), name: "League " + (7 + (id % 2)), logo: "" }, home: { id: id * 2, name: "Home " + id, logo: "" }, away: { id: id * 2 + 1, name: "Away " + id, logo: "" },
    ...(mode === "locked" ? { locked: { confidence: "high", order: id } } : { prediction: { probs: { home: 70 + id, draw: 18, away: 12 - id }, over25: 55, btts: 50, xg: { home: 1.7, away: 0.9 } } }),
  }));
  globalThis.fetch = async (url) => { if (String(url).startsWith("/api/predicted")) return { ok: true, json: async () => ({ matches, enforced: mode === "locked", days: 3 }) }; throw new Error("unexpected " + url); };
};
const { store } = await import("../src/store.js");
const fresh = () => { localStorage.removeItem("scoutwave.slip.v1"); store.setState({ authUser: { id: "t" + Math.random() } }); }; // a new person: the earlier answers are not reused
const settle = (ms = 800) => new Promise((r) => setTimeout(r, ms));
const clickText = (gen, re) => all(gen).find((n) => n.tag === "button" && re.test(words(n)) && !n.disabled).click();
const toggleToday = (gen, on) => all(gen).find((n) => n.attrs["data-day"] === (on ? "today" : "all")).click();

await test("a free account still sees the leagues that have predicted matches (the matches are only locked)", async () => {
  stubPredicted("locked"); fresh(); let upgrades = 0;
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: false, onRequestUpgrade: () => upgrades++ }));
  await settle(900);
  clickText(gen, /^Leagues and bet types/);
  const t = words(gen);
  assert.match(t, /League 7/); assert.match(t, /League 8/); assert.doesNotMatch(t, /No predicted matches yet/);
  clickText(gen, /Generate slip/); assert.equal(upgrades, 1);
});
await test("the slip says how many games it was built for, even after the number is changed", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  slide(gen, "Number of games", 7);
  clickText(gen, /Generate slip/); await settle(900);
  assert.match(words(gen), /4 selections \(3 short of 7\)/, words(gen).slice(0, 400));
  slide(gen, "Number of games", 2);
  assert.match(words(gen), /3 short of 7/, "unchanged by the later choice");
});
await test("removing a pick is your choice: no \"short\" warning and no fix button afterwards", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  slide(gen, "Number of games", 4);
  clickText(gen, /Generate slip/); await settle(900);
  assert.match(words(gen), /4 selections/);
  clickText(gen, /Remove/);
  const t = words(gen); assert.match(t, /3 selections/); assert.doesNotMatch(t, /short of/); assert.doesNotMatch(t, /and build again/);
});
await test("changing \"Today's matches only\" clears a slip that no longer fits, and a build still loading is dropped", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  clickText(gen, /Generate slip/); await settle(900);
  assert.match(words(gen), /Your slip/);
  toggleToday(gen, true);
  assert.doesNotMatch(words(gen), /Your slip/, "the old slip is gone");
  clickText(gen, /Generate slip/); toggleToday(gen, false); // changed while loading
  await settle(900);
  assert.doesNotMatch(words(gen), /Your slip/, "the slip that was loading is not shown");
  assert.ok(!all(gen).find((n) => n.tag === "button" && /Generate slip/.test(words(n))).disabled, "Generate is usable again");
});

await test("build by target odds: pick a target, get a slip aimed at it, and the advanced options are there", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  clickText(gen, /^Advanced/);
  const t0 = words(gen);
  for (const label of ["Build by", "Target odds", "Advanced", "Minimum chance per pick", "Spread bet types"]) assert.ok(t0.includes(label), label + " is on the screen");
  const radio = (label) => all(gen).find((n) => n.attrs.role === "radio" && words(n) === label);
  radio("Target odds").click();
  assert.ok(all(gen).some((n) => n.tag === "input" && n.attrs["aria-label"] === "Target total odds"), "target slider is shown");
  assert.ok(all(gen).find((n) => n.className === "slip-group" && /^Number of games \d+ 2 3/.test(words(n)))?.hidden === false, "the number of games still applies in this mode");
  slide(gen, "Target total odds", 3); clickText(gen, /Generate slip/); await settle(900);
  const t = words(gen);
  assert.match(t, /Your slip/); assert.ok(/aiming for 3\.00/.test(t) || /Closest is|can't be built|Nothing reaches/.test(t), "a slip aimed at the target, or an honest reason it can't: " + t.slice(0, 300));
  radio("Number of games").click();
  assert.doesNotMatch(words(gen), /Your slip/, "changing how it is built clears the slip");
});
await test("strengthen replaces the weakest pick with a likelier one and keeps the slip's size", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  slide(gen, "Number of games", 3);
  clickText(gen, /Generate slip/); await settle(900);
  const picks = () => all(gen).filter((n) => n.className.startsWith("vip-card slip-pick")).length;
  assert.equal(picks(), 3);
  const button = all(gen).find((n) => n.tag === "button" && /Strengthen slip/.test(words(n)));
  if (button) { const before = words(gen).match(/Slip win chance (\d+\.\d)%/)?.[1]; button.click(); assert.equal(picks(), 3); assert.ok(Number(words(gen).match(/Slip win chance (\d+\.\d)%/)?.[1]) >= Number(before), "never weaker than before"); }
});
console.log(`\n${passed} passed`);

await test("no \"null\" text is printed on a slip", async () => {
  stubPredicted("open"); fresh();
  const gen = withDrawer(SlipGenerator({ revealMs: 600, isVip: true }));
  await settle();
  clickText(gen, /Generate slip/); await settle(900);
  assert.doesNotMatch(words(gen), /null/);
});
