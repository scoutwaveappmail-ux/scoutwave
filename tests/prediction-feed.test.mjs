// Run with:  node tests/prediction-feed.test.mjs
// The predicted-matches list: which day a match belongs to, the leagues on offer, and the order.
import assert from "node:assert/strict";
class N { constructor(t){this.tag=t;this.children=[];this.attrs={};this.style={};this.className="";this.textContent="";this.classList={add:()=>{},remove:()=>{},toggle:()=>{}};}
  setAttribute(k,v){this.attrs[k]=String(v);} getAttribute(k){return this.attrs[k]} append(...c){this.children.push(...c.flat().filter(Boolean));} appendChild(c){this.children.push(c);return c;} replaceChildren(...c){this.children=c.flat().filter(Boolean);}
  get childNodes(){return []} cloneNode(){return new N(this.tag)} set innerHTML(v){} hasAttribute(k){return k in this.attrs} removeAttribute(k){delete this.attrs[k]} addEventListener(){} removeEventListener(){} get isConnected(){return true}
  text(){return (this.textContent||"")+this.children.map(c=>typeof c==="string"?c:c.text()).join(" ")} }
globalThis.document={createElement:t=>new N(t),createElementNS:(n,t)=>new N(t),createTextNode:s=>{const n=new N("#t");n.textContent=s;return n},documentElement:{dataset:{}},addEventListener(){},body:new N("body"),querySelector:()=>null,getElementById:()=>null};
const store=()=>{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i],get length(){return m.size}}};
globalThis.window={sessionStorage:store(),localStorage:store(),addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),location:{pathname:"/",hash:"",search:"",origin:"https://x"},history:{pushState(){},replaceState(){}},setTimeout,clearTimeout,innerWidth:390};
globalThis.localStorage=window.localStorage;globalThis.sessionStorage=window.sessionStorage;
const { bucketOf, countByDay, leaguesOf, arrange } = await import("../src/components/PredictionFeed.js");
let passed = 0; const test = (name, fn) => { fn(); passed++; console.log("ok  " + name); };

const now = new Date(2026, 11, 1, 12, 0, 0); // 1 December 2026, noon, in the viewer's own time zone
const at = (dayOffset, hour) => new Date(2026, 11, 1 + dayOffset, hour, 0, 0).toISOString();
const item = (id, kickoff, leagueId, order, pickProb) => ({ fx: { fixture: { id, date: kickoff }, league: { id: leagueId, name: "League " + leagueId } }, prediction: { order, pickProb } });
const items = [
  item(1, at(0, 20), 39, 2, 55), item(2, at(0, 15), 140, 0, 71), item(3, at(0, 9), 39, 1, 60), // 3 has already kicked off
  item(4, at(1, 18), 39, 3, 48), item(5, at(2, 18), 135, 4, 52), item(6, at(0, 21), 39, undefined, 66),
];

test("a kick-off belongs to today, tomorrow or later by the viewer's own calendar day", () => {
  assert.equal(bucketOf(at(0, 23), now), "today"); assert.equal(bucketOf(at(1, 0), now), "tomorrow");
  assert.equal(bucketOf(at(1, 23), now), "tomorrow"); assert.equal(bucketOf(at(2, 0), now), "later"); assert.equal(bucketOf(at(30, 12), now), "later");
});
test("matches that have started are never listed or counted", () => {
  const counts = countByDay(items, now.getTime());
  assert.deepEqual(counts, { today: 3, tomorrow: 1, later: 1 });
  assert.ok(!arrange(items, { day: "today" }, now.getTime()).some((i) => i.fx.fixture.id === 3));
});
test("top picks follow the server's ranking, unranked matches last, then the stronger chance", () => {
  assert.deepEqual(arrange(items, { day: "today", sort: "best" }, now.getTime()).map((i) => i.fx.fixture.id), [2, 1, 6]);
});
test("kick-off order is plain time order", () => {
  assert.deepEqual(arrange(items, { day: "today", sort: "time" }, now.getTime()).map((i) => i.fx.fixture.id), [2, 1, 6]);
  assert.deepEqual(arrange([item(7, at(0, 22), 1, 0, 90), item(8, at(0, 13), 1, 1, 50)], { day: "today", sort: "time" }, now.getTime()).map((i) => i.fx.fixture.id), [8, 7]);
});
test("a league filter keeps only that league, and the leagues on offer are the busiest first", () => {
  assert.deepEqual(arrange(items, { day: "today", league: 39 }, now.getTime()).map((i) => i.fx.fixture.id), [1, 6]);
  assert.deepEqual(leaguesOf(arrange(items, { day: "today" }, now.getTime())).map((l) => [l.id, l.n]), [[39, 2], [140, 1]]);
});
console.log(`\n${passed} tests passed`);
