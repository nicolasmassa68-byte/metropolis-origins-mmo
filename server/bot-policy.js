// Pure policy: never uses hidden stock of other tribes.
const n=v=>Number(v)||0;
export function reserves(pop){return {food:Math.max(18,pop*4),water:Math.max(24,pop*4),wood:24,stone:20,knowledge:10}}
export function rankShortages(stock,caps,pop,forecasts=[]){
 const floor=reserves(pop);
 return ['food','water','wood','stone'].map(kind=>{
 const net=n(forecasts.find(x=>x.kind===kind)?.netHour),target=Math.min(n(caps[kind])||Infinity,floor[kind]+Math.max(0,-net*2));
 return {kind,score:(target-n(stock[kind]))/Math.max(1,target),urgent:n(stock[kind])<target};
 }).sort((a,b)=>b.score-a.score);
}
export function tradeDecision(c,stock,caps,pop,forecast=[]){
 const floor=reserves(pop),give=c.requested_kind,get=c.offered_kind,amount=n(c.offered_amount),payment=n(c.requested_amount);
 if(!['wood','stone','food','knowledge'].includes(get)||amount<=0||n(stock[get])+amount>n(caps[get]))return 'decline';
 if(c.kind==='gift')return 'accept';
 if(!['wood','stone','food','knowledge'].includes(give)||give===get||payment<=0)return 'decline';
 if(n(stock[give])-payment<floor[give])return 'decline';
 const value=k=>k==='knowledge'?3:1;
 return amount*value(get)>=payment*value(give)*.85?'accept':'decline';
}
export function chooseTrade(stock,caps,pop,forecast=[]){
 const floor=reserves(pop),keys=['wood','stone','food','knowledge'];
 const need=keys.filter(k=>n(stock[k])<floor[k]*1.3&&n(caps[k])-n(stock[k])>=5).sort((a,b)=>n(stock[a])/floor[a]-n(stock[b])/floor[b])[0];
 const surplus=keys.filter(k=>k!==need&&n(stock[k])>=floor[k]+12).sort((a,b)=>(n(stock[b])-floor[b])-(n(stock[a])-floor[a]))[0];
 if(!need||!surplus)return null;
 const value=k=>k==='knowledge'?3:1;
 const requestedAmount=Math.min(12,Math.floor(n(caps[need])-n(stock[need])),Math.floor((n(stock[surplus])-floor[surplus])*value(surplus)/value(need)));
 const offeredAmount=Math.ceil(requestedAmount*value(need)/value(surplus));
 if(requestedAmount<3||offeredAmount<1)return null;
 return {offeredKind:surplus,requestedKind:need,offeredAmount,requestedAmount};
}
