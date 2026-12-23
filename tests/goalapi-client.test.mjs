// Run with:  node tests/goalapi-client.test.mjs   (a tiny fake DOM, no browser, no network)
// Matches from the second data source (GOAL API) inside the app: never sent to API-Football.
class N { constructor(t){this.tag=t;this.children=[];this.attrs={};this.className="";this.textContent="";this.listeners={};
    this.style={setProperty:()=>{}};this.classList={add:()=>{},remove:()=>{},toggle:()=>{}};this.dataset={};this.value="";this.hidden=false;this.disabled=false;}
  setAttribute(k,v){this.attrs[k]=String(v); if(k==="class")this.className=v;} getAttribute(k){return this.attrs[k]}
  append(...c){this.children.push(...c.flat().filter(Boolean));} appendChild(c){this.children.push(c);return c;}
  replaceChildren(...c){this.children=c.flat().filter(Boolean);} replaceWith(){} hasAttribute(k){return k in this.attrs} removeAttribute(k){delete this.attrs[k]}
  addEventListener(t,f){(this.listeners[t] ||= []).push(f);} removeEventListener(){} focus(){} get isConnected(){return true}
  get childNodes(){return []} cloneNode(){return new N(this.tag)} set innerHTML(v){}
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



const GID = 2_000_000_123;
const goalFx = { fixture: { id: GID, date: "2026-12-09T15:00:00.000Z", timestamp: 1796828400, status: { short: "NS", long: "Not Started", elapsed: null } }, league: { id: 2_000_000_007, name: "Premier League", country: "England", logo: "" }, teams: { home: { id: 2_000_000_001, name: "Home", logo: "", winner: null }, away: { id: 2_000_000_002, name: "Away", logo: "", winner: null } }, goals: { home: null, away: null }, source: "goal" };
const asked = [];
globalThis.fetch = async (url) => { asked.push(String(url)); const u = new URL(url, "https://x"); const ep = u.searchParams.get("endpoint");
  const body = ep === "fixtures" && u.searchParams.get("date") ? [goalFx] : ep === "fixtures" && u.searchParams.get("id") === "55" ? [{ fixture: { id: 55 }, source: "af" }] : [];
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) }; };
const api = await import("../src/api/footballApi.js");
const { predictFixture } = await import("../src/predictions/engine.js");

await test("a match from the second source is remembered from its list and can be opened without asking API-Football", async () => {
  await api.getFixturesByDate("2026-12-09");
  asked.length = 0;
  const got = await api.getFixtureById(GID);
  assert.equal(got.length, 1); assert.equal(got[0].teams.home.name, "Home");
  assert.ok(asked.every((u) => !/[?&]id=2000000123/.test(u)), "the GOAL id was never sent: " + asked.join(" "));
});
await test("its details (events, lineups, statistics, head to head, form) are not requested at all", async () => {
  asked.length = 0;
  for (const rows of [await api.getFixtureEvents(GID), await api.getFixtureLineups(GID), await api.getFixtureStatistics(GID), await api.getHeadToHead(2_000_000_001, 2_000_000_002), await api.getTeamFixtures(2_000_000_001, { last: 5 })]) assert.deepEqual(rows, []);
  assert.equal(asked.length, 0, "no request: " + asked.join(" "));
});
await test("a match that was never listed has nothing to show, and still costs no request", async () => {
  asked.length = 0;
  assert.deepEqual(await api.getFixtureById(2_000_000_999), []); assert.equal(asked.length, 0);
});
await test("API-Football matches are unchanged, and predictions are not looked up for a GOAL match", async () => {
  asked.length = 0;
  const af = await api.getFixtureById(55); assert.equal(af[0].fixture.id, 55); assert.equal(asked.length, 1);
  asked.length = 0;
  assert.equal(await predictFixture(goalFx), null); assert.equal(asked.length, 0);
});
console.log(`\n${passed} passed`);
