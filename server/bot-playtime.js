// Real-time play schedules: deterministic per tribe and calendar day, stable across restarts.
const DAY=86400000,MINUTE=60000;
function hash(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
const random=(key,min,max)=>min+hash(key)%(max-min+1);
const parisClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',timeZoneName:'longOffset'});
function parisOffset(time){
 const offset=parisClock.formatToParts(time).find(part=>part.type==='timeZoneName').value;
 const [,sign,hours,minutes]=offset.match(/^GMT([+-])(\d{2}):(\d{2})$/);
 return (Number(hours)*60+Number(minutes))*(sign==='-'?-1:1)*MINUTE;
}
function dailyRoutine(key,now){
 const hour=60*MINUTE;
 const localTime=now+parisOffset(now);
 const localDay=Math.floor(localTime/DAY)*DAY;
 const localMinute=Math.floor((localTime-localDay)/MINUTE);
 const wakeAt=day=>day+7*hour-parisOffset(day+7*hour);
 const dayStart=localDay-parisOffset(localDay);
 const wake=wakeAt(localDay);
 const nextWake=wakeAt(localDay+DAY);
 const bedtime=nextWake-8*hour;
 const active=now>=wake&&now<bedtime;
 const end=Math.floor((bedtime+parisOffset(bedtime)-localDay)/MINUTE);
 return {type:'passionne',active,cooldown:random(key+':'+localDay+':cooldown',180,360)*1000,
  dailyLimit:null,activeMinutes:Math.floor((bedtime-wake)/MINUTE),sessions:[{start:420,end}],
  dayStart,localMinute,nextConnection:new Date(now<wake?wake:nextWake).toISOString(),
  sessionEnd:active?new Date(bedtime).toISOString():null,chronotype:'matinal'};
}
export function botPlaySchedule(id,now=Date.now()){
 const key=String(id);
 const [forcedId,forcedUntil]=String(process.env.BOT_FORCE_SESSION||'').split(':');
 const until=Number(forcedUntil);
 if(key===forcedId&&Number.isFinite(until)&&now<until){const routine=dailyRoutine(key,now);return {...routine,active:true,sessionEnd:new Date(until).toISOString(),nextConnection:new Date(now).toISOString()};}
 if(process.env.BOT_DAILY_ROUTINE_ID===key)return dailyRoutine(key,now);
 const profile=hash(key+':profile')%10;
 const type=profile<4?'occasionnel':profile<8?'regulier':'passionne';
 // Stable chronotypes across the full day; sessions use real-world minutes.
 const offset=random(key+':timezone',-2,2)*60;
 const shifted=now+offset*MINUTE,day=Math.floor(shifted/DAY),minute=Math.floor((shifted-day*DAY)/MINUTE);
 const chronotype=random(key+':chronotype',0,9);
 const phase=chronotype<3?0:chronotype<6?360:chronotype<8?720:1080;
 const dailyLimit=null;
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
 const sessions=sessionsFor(day),daily=key+':'+day;
 const current=sessions.find(s=>minute>=s.start&&minute<s.end);
 const next=sessions.find(s=>s.start>minute);
 const dayStart=day*DAY-offset*MINUTE;
 const nextConnection=next?dayStart+next.start*MINUTE:dayStart+DAY+sessionsFor(day+1)[0].start*MINUTE;
 const cooldown=random(daily+':cooldown',type==='occasionnel'?300:180,type==='occasionnel'?600:420)*1000;
 return {type,active:Boolean(current),cooldown,dailyLimit,activeMinutes:sessions.reduce((sum,s)=>sum+s.end-s.start,0),sessions,dayStart,localMinute:minute,nextConnection:new Date(nextConnection).toISOString(),sessionEnd:current?new Date(dayStart+current.end*MINUTE).toISOString():null,chronotype:phase===0?'matinal':phase===360?'journée':phase===720?'soirée':'nocturne'};
}
