import { h, text } from "../utils/h.js";
const DAY_LABELS=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
export function DateStrip({selectedOffset,onSelectDay}){
 const today=new Date();
 const days=[-3,-2,-1,0,1,2,3].map(offset=>{const d=new Date(today);d.setDate(today.getDate()+offset);return{offset,label:offset===0?"Today":DAY_LABELS[d.getDay()],date:d.getDate()}});
 const strip=h("div",{className:"date-strip"},days.map(({offset,label,date})=>{
  const active=offset===selectedOffset;
  return h("button",{className:"date-strip-day "+(active?"active":""),onClick:()=>onSelectDay(offset),"aria-pressed":active},[
   text("span",{className:"date-strip-label"},label),
   text("span",{className:"date-strip-number mono"},date)
  ]);
 }));
 // Any other day: a calendar under the week strip. Days are compared as plain dates, so clock changes can't shift them.
 const dayNumber=(y,m,d)=>Date.UTC(y,m,d)/86400000, todayNumber=dayNumber(today.getFullYear(),today.getMonth(),today.getDate());
 const shown=new Date((todayNumber+selectedOffset)*86400000).toISOString().slice(0,10);
 const picker=h("input",{type:"date",className:"date-picker",value:shown,"aria-label":"Pick any date",onChange:(e)=>{
  const [y,m,d]=e.target.value.split("-").map(Number);
  if(y) onSelectDay(dayNumber(y,m-1,d)-todayNumber);
 }});
 picker.value=shown;
 strip.appendChild(h("label",{className:"date-picker-row"},[text("span",{},"Calendar"),picker])); // inside the strip so it stays stuck with it
 return strip;
}
