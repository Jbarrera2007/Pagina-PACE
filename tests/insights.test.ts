import { buildInsights } from "../src/lib/insights";
const now=new Date("2026-12-21T10:00:00Z");
const mk=(d:number,km:number,min:number)=>({id:""+d,name:"Rodaje",date:new Date(now.getTime()-d*86400000).toISOString(),distanceM:km*1000,movingTimeS:min*60,paceS:300,avgHr:null,maxHr:null,cadence:null,elevationM:0,sufferScore:null,source:"strava",raw:{}});
console.log("vacío:",buildInsights([],now).length);
const normal=[2,4,6,9,11,13,16,18,20,23,25,27,30,32].map(d=>mk(d,8,45));
console.log(buildInsights(normal as any,now).map(i=>i.title));
const spike=[...normal,mk(1,20,120),mk(0,15,90),mk(3,14,80)];
console.log(buildInsights(spike as any,now).map(i=>i.title));
console.log("parado:",buildInsights([mk(9,8,45),mk(12,8,45)] as any,now).map(i=>i.title));
