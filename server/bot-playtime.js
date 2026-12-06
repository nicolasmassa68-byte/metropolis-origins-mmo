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
 const dailyLimit=type==='occasionnel'?18:type==='regulier'?30:45;
 function sessionsFor(d){
  const daily=key+':'+d,weekend=[0,6].includes(new Date(d*DAY).getUTCDay());
  const windows=type==='occasionnel'?[[0,90,25,40],[600,720,30,50]]:type==='regulier'?[[0,100,30,45],[360,480,20,35],[660,780,35,60]]:[[0,100,30,50],[240,330,25,45],[480,600,30,50],[720,840,40,65]];
  const sessions=[];
  for(let i=0;i<windows.length;i++){const [lo,hi,min,max]=windows[i];const start=(phase+random(daily+':start:'+i,lo,hi))%1440;const duration=random(daily+':duration:'+i,min,max)+(weekend&&i===windows.length-1?10:0);
   // Keep each daily session inside its own local day, including night profiles.
   sessions.push({start,end:Math.min(1440,start+duration)});}
  return sessions.sort((a,b)=>a.start-b.start);
 }
 const sessions=sessionsFor(day),daily=key+':'+day;
 const current=sessions.find(s=>minute>=s.start&&minute<s.end);
 const next=sessions.find(s=>s.start>minute);
 const dayStart=day*DAY-offset*MINUTE;
 const nextConnection=next?dayStart+next.start*MINUTE:dayStart+DAY+sessionsFor(day+1)[0].start*MINUTE;
 const cooldown=random(daily+':cooldown',75,150)*1000;
 return {type,active:Boolean(current),cooldown,dailyLimit,activeMinutes:sessions.reduce((sum,s)=>sum+s.end-s.start,0),sessions,dayStart,localMinute:minute,nextConnection:new Date(nextConnection).toISOString(),sessionEnd:current?new Date(dayStart+current.end*MINUTE).toISOString():null,chronotype:phase===0?'matinal':phase===360?'journée':phase===720?'soirée':'nocturne'};
}
