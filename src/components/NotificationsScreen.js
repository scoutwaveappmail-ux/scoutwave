import { h, text } from "../utils/h.js";
import { PageHeader } from "./PageHeader.js";

const PREFS = [
  ["players","Followed players","Goals, assists and cards for players you've starred.","user-round"]
];
function settingsRow([key,title,desc,icon],prefs,onTogglePref){
 return h("div",{className:"settings-row"},[
  h("div",{className:"settings-icon"},[h("i",{"data-lucide":icon})]),
  h("div",{className:"settings-copy"},[text("strong",{},title),text("span",{},desc)]),
  toggleSwitch(!!prefs[key],()=>onTogglePref(key),title)
 ]);
}

function toggleSwitch(on, callback, label) {
 return h("button",{className:"settings-toggle "+(on?"on":""),"aria-label":label,"aria-pressed":on,onClick:callback},[
  h("span",{className:"settings-toggle-knob"})
 ]);
}

export function NotificationsScreen({prefs,onTogglePref,onBack}) {
 return h("main",{className:"screen notifications-screen"},[
  PageHeader({title:"Notifications",onBack}),
  h("section",{className:"settings-intro"},[
   text("p",{},"Choose which banners you see.")
  ]),
  h("section",{className:"settings-list card"},PREFS.map((def)=>settingsRow(def,prefs,onTogglePref))),
  text("p",{className:"screen-note"},"Banners show while Scoutwave is open.")
 ]);
}