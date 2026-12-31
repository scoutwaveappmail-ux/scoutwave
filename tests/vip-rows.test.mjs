// Run with:  node tests/vip-rows.test.mjs   (a tiny fake DOM, no browser)
class N { constructor(t){this.tag=t;this.children=[];this.attrs={};this.style={};this.className="";this.textContent=""; this.classList={add:()=>{},remove:()=>{}};}
  setAttribute(k,v){this.attrs[k]=String(v); if(k==="class")this.className=v;} getAttribute(k){return this.attrs[k]}
  append(...c){this.children.push(...c.flat().filter(Boolean));} appendChild(c){this.children.push(c);return c;} replaceChildren(...c){this.children=c.flat().filter(Boolean);}
  get childNodes(){return []} cloneNode(){return new N(this.tag)} set innerHTML(v){} hasAttribute(k){return k in this.attrs} removeAttribute(k){delete this.attrs[k]} addEventListener(){} removeEventListener(){} set innerHTML(v){} get isConnected(){return true}
  text(){return (this.textContent||"")+this.children.map(c=>typeof c==="string"?c:c.text()).join(" ")} }
globalThis.document={createElement:t=>new N(t),createElementNS:(n,t)=>new N(t),createTextNode:s=>{const n=new N("#t");n.textContent=s;return n},documentElement:{dataset:{}},addEventListener(){},body:new N("body"),querySelector:()=>null,getElementById:()=>null};
const store=()=>{const m=new Map();return{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i],get length(){return m.size}}};
globalThis.window={sessionStorage:store(),localStorage:store(),addEventListener(){},matchMedia:()=>({matches:false,addEventListener(){}}),location:{pathname:"/",hash:"",search:"",origin:"https://x"},history:{pushState(){},replaceState(){}},setTimeout,clearTimeout,innerWidth:390};
globalThis.localStorage=window.localStorage;globalThis.sessionStorage=window.sessionStorage;
const { PredictionRow, isBanker } = await import("../src/components/PredictionCard.js");
import assert from "node:assert/strict";
let passed = 0; const test = (name, fn) => { fn(); passed++; console.log("ok  " + name); };
const fx = { fixture: { id: 9, date: "2026-10-31T17:30:00Z" }, league: { name: "Premier League", logo: "https://l/1.png" }, teams: { home: { name: "Arsenal", logo: "https://t/1.png" }, away: { name: "Chelsea", logo: "" } } };
const pred = { confidence: "high", pick: "home", pickProb: 52, probs: { home: 52, draw: 26, away: 22 }, xg: { home: 1.84, away: 1.1 } };
const all = (n, out = []) => { out.push(n); (n.children || []).forEach((c) => all(c, out)); return out; };
const words = (n) => n.text().replace(/\s+/g, " ").trim();

const cls = (row, name) => all(row).filter((n) => n.className.split(" ").includes(name));

test("an open row reads: the tip, teams around the kick-off time, then the three chances with the pick filled", () => {
  const row = PredictionRow(pred, fx);
  assert.match(words(row), /^Home win 52% Arsenal .*Chelsea 1 52% X 26% 2 22%$/);
  assert.equal(cls(row, "is-pick").length, 1);
  assert.equal(all(row).filter((n) => n.className === "on").length, 2, "a 52% pick lights two bars");
  assert.match(words(PredictionRow({ ...pred, safe: { market: "1x", prob: 85 } }, fx)), /^Home or draw 85%/);
});
test("the Goals and BTTS tabs show that market, and say so when there is no number", () => {
  assert.match(words(PredictionRow({ ...pred, over25: 61 }, fx, { market: "ou25" })), /^Over 2\.5 goals 61% .*Over 61% Under 39%$/);
  assert.match(words(PredictionRow({ ...pred, btts: 40 }, fx, { market: "btts" })), /^Not both to score 60%/);
  assert.match(words(PredictionRow(pred, fx, { market: "ht" })), /Not ready for this match\.$/);
});
test("the confidence meter follows the level, and a missing crest becomes a quiet placeholder instead of a broken image", () => {
  const lit = (top) => all(PredictionRow({ ...pred, probs: { home: top, draw: 20, away: 10 } }, fx)).filter((n) => n.tag === "i" && n.className === "on").length;
  assert.deepEqual([lit(70), lit(52), lit(44)], [3, 2, 1]);
  const row = PredictionRow(pred, fx);
  assert.equal(all(row).filter((n) => n.tag === "img").length, 1, "Arsenal has its crest");
  assert.equal(all(row).filter((n) => n.className === "pred-crest pred-crest-blank").length, 1, "Chelsea gets the placeholder");
});
test("a locked row shows a lock and no tip, chances or predicted score", () => {
  const row = PredictionRow({ ...pred, likelyScore: { home: 2, away: 1 } }, fx, { locked: true });
  assert.equal(cls(row, "vt-lock").length, 1);
  assert.ok(!/%|predicted|Home win/.test(words(row)));
});
test("a banker needs 85% or more and a predicted score that agrees", () => {
  const p = { ...pred, likelyScore: { home: 2, away: 1 }, safe: { market: "1x", prob: 88 } };
  assert.match(words(PredictionRow(p, fx, { market: "banker" })), /^Home or draw 88%/);
  assert.ok(!isBanker({ ...p, safe: { market: "1x", prob: 84 } }));
  assert.ok(!isBanker({ ...p, safe: { market: "under35", prob: 90 }, likelyScore: { home: 3, away: 1 } }));
});
console.log(`\n${passed} tests passed`);
