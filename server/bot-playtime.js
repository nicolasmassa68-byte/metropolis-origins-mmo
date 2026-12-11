// Real-time play schedules: deterministic per tribe and calendar day, stable across restarts.
const DAY=86400000,MINUTE=60000;
function hash(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
const random=(key,min,max)=>min+hash(key)%(max-min+1);
export function botPlaySchedule(id,now=Date.now()){
 const key=String(id),profile=hash(key+':profile')%10;
 const type=profile<4?'occasionnel':profile<8?'regulier':'passionne';
 // Stable chronotypes across the full day; sessions use real-world minutes.
 const offset=random(key+':timezone',-2,2)*60;
 const shifted=now+offset*MINUTE,day=Math.floor(shifted/DAY),minute=Math.floor((shifted-day*DAY)/MINUTE);
 const chronotype=random(key+':chronotype',0,9);
 const phase=chronotype<3?0:chronotype<6?360:chronotype<8?720:1080;
 const dailyLimit=type==='occasionnel'?35:type==='regulier'?65:110;
 function sessionsFor(d){
  const daily=key+':'+d;
  const count=type==='occasionnel'?3:type==='regulier'?4:5;
  const length=type==='occasionnel'?[20,45]:type==='regulier'?[35,70]:[45,95];
  const windows=Array.from({length:count},(_,i)=>{
   const block=Math.floor(1440/count);
   const duration=random(daily+':duration:'+i,...length);
   const start=i*block+random(daily+':start:'+i,10,block-duration-10);
   return {start,end:start+duration};
  });
  return windows;
 }
 const alwaysActive=process.env.BOT_ALWAYS_ACTIVE_ID===key;
 const sessions=alwaysActive?[{start:0,end:1440}]:sessionsFor(day),daily=key+':'+day;
 const current=sessions.find(s=>minute>=s.start&&minute<s.end);
 const next=sessions.find(s=>s.start>minute);
 const dayStart=day*DAY-offset*MINUTE;
 const nextConnection=next?dayStart+next.start*MINUTE:dayStart+DAY+(alwaysActive?0:sessionsFor(day+1)[0].start*MINUTE);
 const cooldown=random(daily+':cooldown',45,120)*1000;
 return {type,active:Boolean(current),cooldown,dailyLimit:alwaysActive?110:dailyLimit,activeMinutes:sessions.reduce((sum,s)=>sum+s.end-s.start,0),sessions,dayStart,localMinute:minute,nextConnection:new Date(nextConnection).toISOString(),sessionEnd:current?new Date(dayStart+current.end*MINUTE).toISOString():null,chronotype:phase===0?'matinal':phase===360?'journée':phase===720?'soirée':'nocturne'};
}
