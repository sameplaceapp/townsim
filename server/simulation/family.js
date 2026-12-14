// Family ties are derived from stable parent IDs and existing marriage records.
// No derived family tree is written into the world save.
const {ageOnDate}=require('./aging');
const {createHash}=require('node:crypto');
const parentsOf=person=>Array.isArray(person?.parentIds)?person.parentIds:[];
function ancestorDistances(person,lookup,maxDepth=Infinity){
  const result=new Map(),queue=parentsOf(person).map(id=>[id,1]);let index=0;
  while(index<queue.length){
    const [id,depth]=queue[index++];if(depth>maxDepth||(result.has(id)&&result.get(id)<=depth))continue;
    result.set(id,depth);if(depth<maxDepth)for(const parent of parentsOf(lookup(id)))queue.push([parent,depth+1]);
  }
  return result;
}
function closeBiological(a,b,lookup,knownAncestors){
  if(!a||!b||a.id===b.id)return !!a&&!!b;
  // Preserve explicit legacy relationship tags even when parentage is absent.
  const tags=new Set(['parent','child','sibling']);
  if(tags.has(a.relationships?.[b.id]?.tag)||tags.has(b.relationships?.[a.id]?.tag))return true;
  const aa=knownAncestors||ancestorDistances(a,lookup),bb=ancestorDistances(b,lookup);
  if(aa.has(b.id)||bb.has(a.id))return true;
  for(const [id,depth] of aa)if(depth<=2&&bb.has(id)&&bb.get(id)<=2)return true;
  return false;
}
class FamilyGraph {
  constructor(world,marriages,calendar){this.world=world;this.marriages=marriages;this.calendar=calendar;this.rebuild();}
  rebuild(){
    const people=new Map(),children=new Map(),marriages=new Map();
    for(const person of [...this.world.characters,...(this.world.deceased||[])]){
      if(!person||typeof person.id!=='string'||!person.id||people.has(person.id))throw new Error('Invalid or duplicate family identity');
      if(person.parentIds!=null&&(!Array.isArray(person.parentIds)||person.parentIds.some(id=>typeof id!=='string'||!id||id===person.id)||new Set(person.parentIds).size!==person.parentIds.length))throw new Error('Invalid family parentage');
      people.set(person.id,person);
      for(const parent of parentsOf(person)){if(!children.has(parent))children.set(parent,new Set());children.get(parent).add(person.id);}
    }
    // Topological validation rejects ancestry cycles without recursion or data loss.
    const indegree=new Map();for(const [id,person] of people)indegree.set(id,parentsOf(person).filter(p=>people.has(p)).length);
    const queue=[...indegree].filter(([,n])=>n===0).map(([id])=>id);let index=0;
    while(index<queue.length){const id=queue[index++];for(const child of children.get(id)||[]){const left=indegree.get(child)-1;indegree.set(child,left);if(left===0)queue.push(child);}}
    if(index!==people.size)throw new Error('Family ancestry contains a cycle');
    for(const record of this.marriages.records){for(const id of record.spouses){if(!marriages.has(id))marriages.set(id,[]);marriages.get(id).push(record);}}
    this.people=people;this.children=children;this.marriagesByPerson=marriages;
    this.activeCount=this.world.characters.length;this.deadCount=(this.world.deceased||[]).length;this.marriageCount=this.marriages.records.length;
  }
  ensureFresh(){if(this.activeCount!==this.world.characters.length||this.deadCount!==(this.world.deceased||[]).length||this.marriageCount!==this.marriages.records.length)this.rebuild();}
  person(id){return this.people.get(id);}
  prohibited(a,b){this.ensureFresh();return closeBiological(a,b,id=>this.people.get(id));}
  siblings(id){
    const person=this.people.get(id),parents=parentsOf(person),candidates=new Set();
    for(const parent of parents)for(const sibling of this.children.get(parent)||[])if(sibling!==id)candidates.add(sibling);
    return [...candidates].map(other=>{
      const otherParents=parentsOf(this.people.get(other)),shared=parents.filter(id=>otherParents.includes(id)).length;
      return {id:other,type:shared>=2?'full_sibling':parents.length>=2&&otherParents.length>=2?'half_sibling':'sibling'};
    });
  }
  // A step relationship is only inferred if the child was born by the end of the marriage.
  existedDuring(person,record){
    if(!person?.birthDate)return false;
    const end=record.divorcedAt||record.endedAt;if(!end)return true;
    const birth=(person.birthDate.year-1)*this.calendar.daysPerYear+person.birthDate.dayOfYear;
    return birth<=end.day;
  }
  treePerson(id){
    const person=this.people.get(id);
    if(!person)return {id,name:null,status:'unknown',age:null,color:null};
    let age=null;
    if(person.deceased)age=Number.isSafeInteger(person.ageAtDeath)?person.ageAtDeath:null;
    else if(person.birthDate)age=ageOnDate(person.birthDate,this.calendar.current());
    return {id,name:person.name||null,status:person.deceased?'deceased':'living',age,color:person.color||null,
      ...(person.birthDate?{birthDate:{...person.birthDate}}:{}),...(person.deceased&&person.diedAt?{diedAt:{...person.diedAt}}:{})};
  }
  treePage(id,group='core',offset=0,limit=8){
    this.ensureFresh();const person=this.people.get(id);if(!person)return null;
    const groups=['parents','grandparents','siblings','spouses','children','grandchildren','other'];
    if(!groups.includes(group)&&group!=='core'||!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>20||(group==='core'&&offset!==0))throw new TypeError('Invalid family tree page');
    const page=type=>{
      let rows=[];const add=(id,relation,extra={})=>{if(id!==person.id)rows.push({id,relation,...extra});};
      if(type==='parents')for(const parent of parentsOf(person))add(parent,'parent');
      if(type==='grandparents')for(const parent of parentsOf(person))for(const grandparent of parentsOf(this.people.get(parent)))add(grandparent,'grandparent');
      if(type==='siblings')for(const sibling of this.siblings(id))add(sibling.id,sibling.type);
      if(type==='children')for(const child of this.children.get(id)||[])add(child,'child');
      if(type==='grandchildren')for(const child of this.children.get(id)||[])for(const grandchild of this.children.get(child)||[])add(grandchild,'grandchild');
      if(type==='spouses')for(const record of this.marriagesByPerson.get(id)||[]){
        const current=record.status==='married'||record.status==='separated';
        add(record.spouses.find(other=>other!==id),current?'spouse':'former_spouse',{marriageId:record.id,marriageStatus:record.status});
      }
      if(type==='other')for(const relative of this.connections(id,{types:new Set(['aunt_uncle','niece_nephew','first_cousin','step_parent','step_child','step_sibling']),includeCompatibility:false}).relationships){
        if(['aunt_uncle','niece_nephew','first_cousin','step_parent','step_child','step_sibling'].includes(relative.type))add(relative.id,relative.type,{marriageId:relative.marriageId,marriageStatus:relative.marriageStatus});
      }
      const seen=new Set();rows=rows.filter(row=>{const key=JSON.stringify([row.id,row.relation,row.marriageId||'']);if(seen.has(key))return false;seen.add(key);return true;});
      rows.sort((a,b)=>a.id.localeCompare(b.id)||a.relation.localeCompare(b.relation)||(a.marriageId||'').localeCompare(b.marriageId||''));
      const start=group==='core'?0:offset,items=rows.slice(start,start+limit).map(row=>({...this.treePerson(row.id),...row}));
      return {items,nextOffset:start+limit<rows.length?start+limit:null};
    };
    const requested=group==='core'?['parents','siblings','spouses','children']:[group];
    const relevant=[id,...parentsOf(person)].flatMap(key=>(this.marriagesByPerson.get(key)||[]).map(record=>[record.id,record.status]));
    relevant.sort((a,b)=>a[0].localeCompare(b[0])||a[1].localeCompare(b[1]));
    const digest=createHash('sha256').update(JSON.stringify(relevant)).digest('hex').slice(0,12);
    return {subject:this.treePerson(id),revision:`${this.activeCount}:${this.deadCount}:${this.marriageCount}:${digest}`,groups:Object.fromEntries(requested.map(type=>[type,page(type)]))};
  }
  connections(id,options={}){
    this.ensureFresh();const person=this.people.get(id);if(!person)return null;
    const results=[],seen=new Set(),lookup=other=>this.people.get(other),ancestors=ancestorDistances(person,lookup);
    const add=(other,type,lineage,extra={})=>{
      if(other===id||(options.types&&!options.types.has(type)))return;const key=JSON.stringify([other,type,extra.marriageId||'']);if(seen.has(key))return;seen.add(key);
      const target=lookup(other);results.push({id:other,name:target?.name||null,status:target?(target.deceased?'deceased':'living'):'unknown',type,lineage,
        romanceProhibited:target&&options.includeCompatibility!==false?closeBiological(person,target,lookup,ancestors):null,...extra});
    };
    const wants=(...types)=>!options.types||types.some(type=>options.types.has(type));
    if(wants('parent'))for(const parent of parentsOf(person))add(parent,'parent','biological');
    if(wants('child'))for(const child of this.children.get(id)||[])add(child,'child','biological');
    const siblings=this.siblings(id);for(const sibling of siblings)add(sibling.id,sibling.type,'biological');
    if(wants('grandparent'))for(const parent of parentsOf(person))for(const grandparent of parentsOf(lookup(parent)))add(grandparent,'grandparent','biological');
    if(wants('grandchild'))for(const child of this.children.get(id)||[])for(const grandchild of this.children.get(child)||[])add(grandchild,'grandchild','biological');
    if(wants('aunt_uncle'))for(const parent of parentsOf(person))for(const sibling of this.siblings(parent))add(sibling.id,'aunt_uncle','biological');
    if(wants('niece_nephew'))for(const sibling of siblings)for(const child of this.children.get(sibling.id)||[])add(child,'niece_nephew','biological');
    if(wants('first_cousin'))for(const parent of parentsOf(person))for(const aunt of this.siblings(parent))for(const cousin of this.children.get(aunt.id)||[])add(cousin,'first_cousin','biological');
    for(const record of this.marriagesByPerson.get(id)||[]){
      const other=record.spouses.find(p=>p!==id),current=record.status==='married'||record.status==='separated';
      const extra={marriageId:record.id,marriageStatus:record.status};add(other,current?'spouse':'former_spouse','marriage',extra);
      for(const child of this.children.get(other)||[]){const c=lookup(child);if(!parentsOf(c).includes(id)&&this.existedDuring(c,record))add(child,'step_child','marriage',extra);}
    }
    for(const parent of parentsOf(person))for(const record of this.marriagesByPerson.get(parent)||[]){
      const other=record.spouses.find(p=>p!==parent),extra={marriageId:record.id,marriageStatus:record.status};
      if(parentsOf(person).includes(other)||!this.existedDuring(person,record))continue;
      add(other,'step_parent','marriage',extra);
      for(const child of this.children.get(other)||[]){
        const c=lookup(child);if(!this.existedDuring(c,record)||parentsOf(c).some(p=>parentsOf(person).includes(p)))continue;
        add(child,'step_sibling','marriage',extra);
      }
    }
    results.sort((a,b)=>a.type.localeCompare(b.type)||(a.name||a.id).localeCompare(b.name||b.id)||a.id.localeCompare(b.id));
    return {id:person.id,name:person.name,status:person.deceased?'deceased':'living',relationships:results};
  }
}
module.exports={FamilyGraph,closeBiological};
