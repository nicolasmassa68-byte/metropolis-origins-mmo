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
 const dailyLimit=type==='occasionnel'?360:type==='regulier'?480:600;
 function sessionsFor(d){
  // Launch hype: four short staggered breaks per day, independently distributed per tribe.
  const daily=key+':'+d;
  const breaks=Array.from({length:4},(_,i)=>{
   const start=i*360+random(daily+':break:'+i,0,320);
   const duration=random(daily+':duration:'+i,20,35);
   return {start,end:start+duration};
  });
  const sessions=[];let cursor=0;
  for(const pause of breaks){
   if(pause.start>cursor)sessions.push({start:cursor,end:pause.start});
   cursor=pause.end;
  }
  if(cursor<1440)sessions.push({start:cursor,end:1440});
  return sessions;
 }
 const sessions=sessionsFor(day),daily=key+':'+day;
 const current=sessions.find(s=>minute>=s.start&&minute<s.end);
 const next=sessions.find(s=>s.start>minute);
 const dayStart=day*DAY-offset*MINUTE;
 const nextConnection=next?dayStart+next.start*MINUTE:dayStart+DAY+sessionsFor(day+1)[0].start*MINUTE;
 const cooldown=Math.round(random(daily+':cooldown',75,150)*1000/30);
 return {type,active:Boolean(current),cooldown,dailyLimit,activeMinutes:sessions.reduce((sum,s)=>sum+s.end-s.start,0),sessions,dayStart,localMinute:minute,nextConnection:new Date(nextConnection).toISOString(),sessionEnd:current?new Date(dayStart+current.end*MINUTE).toISOString():null,chronotype:phase===0?'matinal':phase===360?'journée':phase===720?'soirée':'nocturne'};
}
