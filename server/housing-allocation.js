// Attribution de logements — calcul pur, sans modification des sauvegardes.
// Les occupants déjà logés restent dans leurs huttes. Une exclusion manuelle est respectée.
export function planHousingAssignments({people=[],huts=[],couples=[]}={}){
 const weight=p=>Number(p.age)<8?.5:1;
 const byId=new Map(people.map(person=>[String(person.id),person]));
 const household=new Map();
 for(const couple of couples){
  const mother=String(couple.mother_id),father=String(couple.father_id);
  if(!byId.has(mother)||!byId.has(father))continue;
  if(!household.has(mother))household.set(mother,new Set());
  if(!household.has(father))household.set(father,new Set());
  household.get(mother).add(father);household.get(father).add(mother);
 }
 for(const person of people){
  const id=String(person.id);
  for(const parent of [person.mother_id,person.father_id].filter(Boolean)){
   const parentId=String(parent);
   if(!byId.has(parentId))continue;
   if(!household.has(id))household.set(id,new Set());
   if(!household.has(parentId))household.set(parentId,new Set());
   household.get(id).add(parentId);household.get(parentId).add(id);
  }
 }
 const available=huts.map(h=>({
  id:String(h.id),free:Math.max(0,Number(h.capacity||0)-Number(h.occupied||0)),
  occupied:Number(h.occupied||0)
 })).sort((a,b)=>Number(a.id)-Number(b.id));
 const homes=new Map(people.filter(p=>p.home_building_id!=null).map(p=>[String(p.id),String(p.home_building_id)]));
 const candidates=people.filter(p=>p.home_building_id==null&&!p.housing_auto_opt_out);
 const remaining=new Set(candidates.map(p=>String(p.id)));
 const assignments=[];
 const chooseHome=(person,groupSize=weight(person))=>{
  const choices=available.filter(h=>h.free>=groupSize);
  if(!choices.length)return null;
  const related=household.get(String(person.id))||new Set();
  choices.sort((a,b)=>{
   const familyA=[...related].filter(id=>homes.get(id)===a.id).length;
   const familyB=[...related].filter(id=>homes.get(id)===b.id).length;
   if(familyA!==familyB)return familyB-familyA;
   // Pour un groupe familial vide, préférer une hutte déjà habitée si possible,
   // sans déplacer ses occupants ni pénaliser une hutte pouvant recevoir tout le groupe.
   if(a.occupied!==b.occupied)return b.occupied-a.occupied;
   return Number(a.id)-Number(b.id);
  });
  return choices[0];
 };
 const place=(person,hut)=>{
  const id=String(person.id);
  if(!remaining.has(id)||!hut||hut.free<weight(person))return;
  remaining.delete(id);hut.free-=weight(person);hut.occupied+=weight(person);
  homes.set(id,hut.id);
  assignments.push({personId:person.id,homeId:hut.id});
 };
 // Rassembler les couples sans logement lorsque deux places sont libres.
 for(const couple of couples){
  const first=byId.get(String(couple.mother_id));
  const second=byId.get(String(couple.father_id));
  if(!first||!second||!remaining.has(String(first.id))||!remaining.has(String(second.id)))continue;
  const hut=chooseHome(first,2);
  if(hut){place(first,hut);place(second,hut)}
 }
 // Familles monoparentales sans foyer : réserver ensemble deux lits quand c'est possible.
 for(const child of candidates.filter(p=>Number(p.age)<16)){
  if(!remaining.has(String(child.id)))continue;
  const parent=[child.mother_id,child.father_id].filter(Boolean)
   .map(id=>byId.get(String(id))).find(p=>p&&remaining.has(String(p.id)));
  if(!parent)continue;
  const hut=chooseHome(child,weight(child)+weight(parent));
  if(hut){place(parent,hut);place(child,hut)}
 }
 // Les mineurs rejoignent de préférence un parent déjà installé.
 const pending=candidates.filter(p=>remaining.has(String(p.id))).sort((a,b)=>{
  const childA=Number(a.age)<16?0:1,childB=Number(b.age)<16?0:1;
  return childA-childB||Number(a.id)-Number(b.id);
 });
 for(const person of pending){
  if(!remaining.has(String(person.id)))continue;
  place(person,chooseHome(person));
 }
 return assignments;
}
