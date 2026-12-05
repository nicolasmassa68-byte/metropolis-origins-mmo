// Real-time play schedules: deterministic per tribe and calendar day, stable across restarts.
const DAY=86400000,MINUTE=60000;
function hash(s){let h=2166136261;for(const c of String(s)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
const random=(key,min,max)=>min+hash(key)%(max-min+1);
export function botPlaySchedule(id,now=Date.now()){
 const key=String(id),profile=hash(key+':profile')%10;
 const type=profile<4?'occasionnel':profile<8?'regulier':'passionne';
 // All times are real-world minutes, not accelerated game days.
 const offset=random(key+':timezone',-2,2)*60;
 const shifted=now+offset*MINUTE,day=Math.floor(shifted/DAY),minute=Math.floor((shifted-day*DAY)/MINUTE);
 const daily=key+':'+day,weekday=new Date(day*DAY).getUTCDay(),weekend=weekday===0||weekday===6;
 const windows=type==='occasionnel'?[[720,840,15,25],[1080,1320,25,40]]:type==='regulier'?[[420,540,15,25],[1080,1290,40,65]]:[[420,540,20,35],[720,840,20,35],[1050,1260,45,75]];
 const sessions=[];
 // Occasional players sometimes skip the entire day.
 if(type!=='occasionnel'||random(daily+':absence',0,6)!==0){
  for(let i=0;i<windows.length;i++){const [lo,hi,min,max]=windows[i];const start=random(daily+':start:'+i,lo,hi),duration=random(daily+':duration:'+i,min,max)+(weekend&&i===windows.length-1?10:0);sessions.push({start,end:start+duration});}
 }
 const active=sessions.some(s=>minute>=s.start&&minute<s.end);
 const cooldown=random(daily+':cooldown',75,150)*1000;
 const dailyLimit=type==='occasionnel'?18:type==='regulier'?30:45;
 const activeMinutes=sessions.reduce((sum,s)=>sum+s.end-s.start,0);
 return {type,active,cooldown,dailyLimit,activeMinutes,sessions,dayStart:day*DAY-offset*MINUTE,localMinute:minute};
}
