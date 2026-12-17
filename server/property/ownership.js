const {randomUUID}=require('node:crypto');
const PUBLIC_BUILDINGS=new Set(['church','park','school','guardpost','docks']);
const COMMUNITY='village:willowbrook';
const timeValue=t=>((t.day-1)*24+t.hour)*60+t.minute;
const validTime=t=>t&&Number.isSafeInteger(t.day)&&t.day>=1&&Number.isInteger(t.hour)&&t.hour>=0&&t.hour<24&&Number.isInteger(t.minute)&&t.minute>=0&&t.minute<60;
const equalOwner=(a,b)=>a===null?b===null:!!b&&a.type===b.type&&a.id===b.id;
const validOwner=o=>o===null||!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===2&&
  ((o.type==='individual'&&typeof o.id==='string'&&/^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/.test(o.id))||
   (o.type==='community'&&o.id===COMMUNITY));
class PropertyOwnership {
  constructor(world,history,persist){
    this.world=world;this.history=history;this.persist=persist;
    for(const [id,building] of Object.entries(world.buildings)){
      if(!building||building.id!==id)throw new Error('Invalid building identity');
      if(building.ownership===undefined){
        let owner=null;
        if(typeof building.owner==='string'&&building.owner)owner={type:'individual',id:building.owner};
        else if(!Object.hasOwn(building,'owner')&&PUBLIC_BUILDINGS.has(id))owner={type:'community',id:COMMUNITY};
        building.ownership={owner,acquiredAt:null,history:[]};
      }
      this.validate(building.ownership,id);
      delete building.owner;
    }
  }
  validate(value,buildingId){
    if(!value||!validOwner(value.owner)||!(value.acquiredAt===null||validTime(value.acquiredAt))||!Array.isArray(value.history)||
       (value.acquiredAt&&timeValue(value.acquiredAt)>timeValue(this.world.time)))throw new Error('Invalid property ownership');
    let last=null;const seen=new Set();
    for(const change of value.history){
      if(!change||!validOwner(change.from)||!validOwner(change.to)||!validTime(change.at)||typeof change.eventId!=='string'||
         equalOwner(change.from,change.to)||seen.has(change.eventId)||timeValue(change.at)>timeValue(this.world.time)||(last&&(timeValue(change.at)<timeValue(last.at)||!equalOwner(last.to,change.from))))throw new Error('Invalid property history');
      seen.add(change.eventId);
      const event=this.history.get(change.eventId);
      if(!event||event.type!=='property_transferred'||event.metadata.buildingId!==buildingId||!event.entities.some(e=>e.kind==='building'&&e.id===buildingId)||!equalOwner(event.metadata.from,change.from)||!equalOwner(event.metadata.to,change.to)||timeValue(event.time)!==timeValue(change.at))throw new Error('Inconsistent property history');
      last=change;
    }
    if(last&&(!equalOwner(last.to,value.owner)||!value.acquiredAt||timeValue(last.at)!==timeValue(value.acquiredAt)))throw new Error('Inconsistent current property owner');
  }
  describe(owner){
    if(!owner)return {type:'unowned',id:null,name:'Unowned'};
    if(owner.type==='community')return {type:'community',id:COMMUNITY,name:'Community'};
    const person=this.world.characters.find(c=>c.id===owner.id)||this.world.deceased.find(c=>c.id===owner.id);
    return {type:'individual',id:owner.id,name:person?.name||owner.id,deceased:!!person?.deceased,known:!!person};
  }
  info(id){const building=this.world.buildings[id];if(!building)return null;return {...structuredClone(building.ownership),displayOwner:this.describe(building.ownership.owner)};}
  displayFor(id){const building=this.world.buildings[id];return building ? this.describe(building.ownership.owner) : null;}
  ownedBy(id){return Object.values(this.world.buildings).filter(b=>b.ownership?.owner?.type==='individual'&&b.ownership.owner.id===id).map(b=>({id:b.id,name:b.name}));}
  transfer(buildingId,owner,transactionId=randomUUID()){
    const building=this.world.buildings[buildingId];if(!building)throw new TypeError('Unknown building');
    if(!validOwner(owner))throw new TypeError('Invalid owner');
    if(owner?.type==='individual'&&!this.world.characters.some(c=>c.id===owner.id))throw new TypeError('Owner must be a living resident');
    if(typeof transactionId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9:._-]{0,100}$/.test(transactionId))throw new TypeError('Invalid transaction ID');
    const eventId=`property:${transactionId}`,prior=this.history.get(eventId);
    if(prior){
      if(prior.type!=='property_transferred'||prior.metadata.buildingId!==buildingId||!equalOwner(prior.metadata.to,owner))throw new Error('Property transaction ID already used');
      if(this.persist)this.persist();return false;
    }
    const current=building.ownership;
    if(equalOwner(current.owner,owner))return false;
    const from=structuredClone(current.owner),to=structuredClone(owner),at={...this.world.time};
    const entities=[{kind:'building',id:buildingId}];
    for(const person of [from,to])if(person?.type==='individual'&&!entities.some(e=>e.kind==='character'&&e.id===person.id))entities.push({kind:'character',id:person.id});
    this.history.record({id:eventId,type:'property_transferred',description:`Ownership of ${building.name} changed`,entities,metadata:{buildingId,from,to}});
    building.ownership={owner:to,acquiredAt:at,history:[...current.history,{from,to,at,eventId}]};
    try { if(this.persist)this.persist(); }
    catch(err){building.ownership=current;this.history.rollbackLast(eventId);throw err;}
    return true;
  }
}
module.exports={PropertyOwnership,COMMUNITY};
