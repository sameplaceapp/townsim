const {createHash,randomUUID}=require('node:crypto');
const {ageOnDate}=require('./aging');
const {isAdult,isInfant}=require('./development');
const {planHousing}=require('./housing');
const nowTime=world=>({...world.time});
const validTime=t=>t&&Number.isSafeInteger(t.day)&&t.day>=1&&Number.isInteger(t.hour)&&t.hour>=0&&t.hour<24&&Number.isInteger(t.minute)&&t.minute>=0&&t.minute<60;
const minute=t=>((t.day-1)*24+t.hour)*60+t.minute;
function willingToShare(a,b) {
  const ids=[a.id,b.id].sort(),traits=[...(a.personality||[]),...(b.personality||[])];
  const threshold=Math.max(20,Math.min(70,50-traits.filter(t=>t==='cautious').length*8+traits.filter(t=>t==='kind').length*3));
  return parseInt(createHash('sha256').update(JSON.stringify(ids)).digest('hex').slice(0,8),16)%100<threshold;
}
class Households {
  constructor(world,worldId,calendar,history,partnerships,saved,config) {
    this.world=world;this.calendar=calendar;this.history=history;this.partnerships=partnerships;
    this.pendingBirths=()=>[];
    this.adultAge=config?.adultAge ?? 18;
    this.shortageActive=saved?.shortageActive ?? false;
    if(typeof this.shortageActive!=='boolean')throw new Error('Invalid housing shortage state');
    // Materialize the old implicit four places on upgrade. Future config
    // changes must not resize an existing home.
    for(const [id,building] of Object.entries(world.buildings)){
      if(!this.isResidence(id))continue;
      if(building.capacity===undefined)building.capacity=config?.capacityByType?.[building.type] ?? 4;
      if(!Number.isSafeInteger(building.capacity)||building.capacity<0)throw new Error('Invalid residential capacity');
    }
    this.records=new Map();this.byMember=new Map();this.intent=Object.create(null);
    if(saved===undefined){this.initialize(worldId);return;}
    if(!saved||saved.version!==1||!Array.isArray(saved.records)||!saved.intent||typeof saved.intent!=='object'||Array.isArray(saved.intent))throw new Error('Invalid household state');
    const people=new Map(world.characters.map(c=>[c.id,c]));
    for(const row of saved.records){
      if(!row||typeof row.id!=='string'||!row.id||this.records.has(row.id)||!['active','merged','inactive'].includes(row.status)||
        !Array.isArray(row.members)||!row.members.length||row.members.some(id=>typeof id!=='string'||!id)||new Set(row.members).size!==row.members.length||
        !(row.residenceId===null||(row.status==='active'?this.isResidence(row.residenceId):typeof row.residenceId==='string'&&!!row.residenceId))||
        !(row.createdAt===null||validTime(row.createdAt))||!validTime(row.observedAt)||
        minute(row.observedAt)>minute(world.time)||(row.createdAt&&minute(row.createdAt)>minute(world.time))||
        !Number.isSafeInteger(row.lastMoveDay)||row.lastMoveDay<1||row.lastMoveDay>world.time.day)throw new Error('Invalid household record');
      if(row.status==='merged'&&(!validTime(row.endedAt)||minute(row.endedAt)>minute(world.time)||typeof row.mergedInto!=='string'))throw new Error('Invalid merged household');
      if(row.status==='inactive'&&(!validTime(row.endedAt)||minute(row.endedAt)>minute(world.time)))throw new Error('Invalid inactive household');
      if(row.cohabitation!==undefined&&(!row.cohabitation||typeof row.cohabitation.partnershipId!=='string'||
        typeof row.cohabitation.moverId!=='string'||!row.members.includes(row.cohabitation.moverId)||
        !(row.cohabitation.previousResidenceId===null||(typeof row.cohabitation.previousResidenceId==='string'&&!!row.cohabitation.previousResidenceId))))throw new Error('Invalid household cohabitation');
      const copy=structuredClone(row);this.records.set(copy.id,copy);
      if(copy.status==='active')for(const id of copy.members){
        const person=people.get(id);
        if(!person||this.byMember.has(id)||(copy.residenceId!==null&&person.home!==copy.residenceId))throw new Error('Inconsistent household membership');
        this.byMember.set(id,copy);
      }
    }
    for(const person of world.characters)if(!this.byMember.has(person.id))throw new Error('Resident has no household');
    for(const row of this.records.values())if(row.status==='merged'&&!this.records.has(row.mergedInto))throw new Error('Missing merged household destination');
    for(const [id,value] of Object.entries(saved.intent)){
      const p=partnerships.active.get(id);
      if(!p||!value||!Number.isSafeInteger(value.firstDay)||value.firstDay<1||!Number.isSafeInteger(value.lastDay)||value.lastDay<value.firstDay||value.lastDay>world.time.day||
        !Number.isSafeInteger(value.days)||value.days<1||value.days>value.lastDay-value.firstDay+1||!Array.isArray(value.initiators)||value.initiators.length<1||value.initiators.length>2||
        new Set(value.initiators).size!==value.initiators.length||value.initiators.some(person=>!p.partners.includes(person)))throw new Error('Invalid household intent');
      this.intent[id]={...value,initiators:[...value.initiators]};
    }
  }
  isResidence(id){const building=typeof id==='string'?this.world.buildings[id]:null;return !!building&&building.type==='home'&&Array.isArray(building.door)&&building.door.length===2;}
  capacity(id){return this.isResidence(id)?this.world.buildings[id].capacity:0;}
  housingDemand(){return planHousing(this).summary;}
  reservedAt(id,mover){
    return this.pendingBirths().filter(p=>p.gestationalParent===mover||
      this.byMember.get(p.gestationalParent)?.residenceId===id).length;
  }
  occupancy(id){let n=0;for(const row of this.records.values())if(row.status==='active'&&row.residenceId===id)n+=row.members.length;return n;}
  initialize(worldId){
    const groups=new Map();
    for(const character of this.world.characters){
      const home=this.isResidence(character.home)?character.home:null;
      const key=home===null?`unassigned:${character.id}`:`home:${home}`;
      if(!groups.has(key))groups.set(key,{home,members:[]});groups.get(key).members.push(character.id);
    }
    for(const [key,group] of groups){
      const id='household:'+createHash('sha256').update(JSON.stringify([worldId,key])).digest('hex');
      const row={id,status:'active',members:group.members,residenceId:group.home,createdAt:null,observedAt:nowTime(this.world),lastMoveDay:this.world.time.day};
      this.records.set(id,row);for(const member of row.members)this.byMember.set(member,row);
    }
  }
  info(id){const row=this.byMember.get(id);return row?{id:row.id,residenceId:row.residenceId,members:[...row.members],status:row.status}:null;}
  record(id,type,description,entities,metadata){
    const buildings=[...new Set([metadata.fromResidenceId,metadata.toResidenceId].filter(Boolean))];
    try{this.history.record({id,type,description,entities:[...entities.map(id=>({kind:'character',id})),...buildings.map(id=>({kind:'building',id}))],metadata});return true;}
    catch(err){console.error('Unable to record household transition:',err.message);return false;}
  }
  onInteraction(a,b,action){
    if(!a||!b||!isAdult(a)||!isAdult(b)||a.id===b.id)return;
    const partnership=this.partnerships.byCharacter.get(a.id);
    if(!partnership||this.partnerships.byCharacter.get(b.id)!==partnership)return;
    const ha=this.byMember.get(a.id),hb=this.byMember.get(b.id),day=this.world.time.day;
    if(!ha||!hb||ha===hb||day-partnership.startedDay<12||
       day-ha.lastMoveDay<6||day-hb.lastMoveDay<6||!a.birthDate||!b.birthDate||
       ageOnDate(a.birthDate,this.calendar.current())<18||ageOnDate(b.birthDate,this.calendar.current())<18||!willingToShare(a,b)){
      delete this.intent[partnership.id];return;
    }
    const ra=a.relationships?.[b.id],rb=b.relationships?.[a.id];
    if(!ra||!rb||[ra,rb].some(r=>r.affection<6||r.trust<5.5)){delete this.intent[partnership.id];return;}
    if(!['flirt','confess','comfort','gift','chat','greet'].includes(action))return;
    let value=this.intent[partnership.id];
    if(!value||day-value.lastDay>12)value=this.intent[partnership.id]={firstDay:day,lastDay:day,days:1,initiators:[a.id]};
    else {if(!value.initiators.includes(a.id))value.initiators.push(a.id);if(day>value.lastDay){value.days++;value.lastDay=day;}}
    if(value.days<3||value.initiators.length<2||day-value.firstDay<2)return;
    // Move only the partner, never the rest of their family. An existing
    // cohabitation record must not be overwritten by another couple.
    const options=[{target:ha,source:hb,mover:b.id},{target:hb,source:ha,mover:a.id}]
      .filter(({target,source,mover})=>target.residenceId!==null&&!target.cohabitation&&
        source.cohabitation?.moverId!==mover&&
        this.occupancy(target.residenceId)+this.reservedAt(target.residenceId,mover)+
          (source.residenceId===target.residenceId?0:1)<=this.capacity(target.residenceId))
      .sort((x,y)=>x.target.residenceId.localeCompare(y.target.residenceId));
    if(!options.length)return;
    const {target,source,mover}=options[0];
    const eventId=`household:${partnership.id}:formed`;
    if(!this.record(eventId,'household_formed','Partners formed a shared household',partnership.partners,
      {householdId:target.id,previousHouseholdId:source.id,moverId:mover,fromResidenceId:source.residenceId,toResidenceId:target.residenceId,partnershipId:partnership.id}))return;
    if(source.members.length===1){source.status='merged';source.endedAt=nowTime(this.world);source.mergedInto=target.id;}
    else {source.members=source.members.filter(id=>id!==mover);source.lastMoveDay=day;}
    target.members.push(mover);target.lastMoveDay=day;
    target.cohabitation={partnershipId:partnership.id,moverId:mover,previousResidenceId:source.residenceId};
    this.byMember.set(mover,target);this.assignHome(this.world.characters.find(c=>c.id===mover),target.residenceId);
    delete this.intent[partnership.id];
  }
  separateResident({row,moverId,destination,reason}){
    const day=this.world.time.day;
    const mover=this.world.characters.find(person=>person.id===moverId);
    if(!mover||!isAdult(mover)||row.members.length<2||this.byMember.get(moverId)!==row)return;
    const partnershipId=reason==='separation'?row.cohabitation.partnershipId:null;
    const id=`household:${randomUUID()}`;
    const eventId=partnershipId?`household:${partnershipId}:split`:`${id}:independent`;
    if(!this.record(eventId,'household_relocated',`${mover.name} moved to a separate household`,[mover.id],
      {householdId:id,previousHouseholdId:row.id,fromResidenceId:row.residenceId,toResidenceId:destination,partnershipId,reason}))return;
    const next={id,status:'active',members:[mover.id],residenceId:destination,createdAt:nowTime(this.world),observedAt:nowTime(this.world),lastMoveDay:day};
    row.members=row.members.filter(member=>member!==mover.id);row.lastMoveDay=day;
    if(partnershipId)delete row.cohabitation;
    this.records.set(id,next);this.byMember.set(mover.id,next);this.assignHome(mover,destination);
  }
  partnershipEnded(partnership){
    delete this.intent[partnership.id];
    const household=this.byMember.get(partnership.partners[0]);
    if(household?.cohabitation?.partnershipId===partnership.id){
      const move=planHousing(this).moves.find(m=>m.row===household&&m.reason==='separation');
      if(move)this.moveHousehold(move);
    }
  }
  assignHome(person,destination){
    person.home=destination;
    // Infants never walk home on their own. Other residents keep their current
    // activity and path and follow their normal schedule to the new address.
    if(isInfant(person)){
      const [x,y]=this.world.buildings[destination].door;
      person.location=destination;person.inside=true;person.pos={x,y};
    }
    for(const p of this.pendingBirths())if(p.gestationalParent===person.id)p.residenceId=destination;
  }
  moveHousehold(move){
    const {row,destination,reason}=move;
    const day=this.world.time.day;
    if(row.status!=='active'||day-row.lastMoveDay<6||this.occupancy(destination))return;
    if(move.moverId){
      if(1+this.reservedAt(destination,move.moverId)<=this.capacity(destination))this.separateResident(move);
      return;
    }
    const reserved=this.pendingBirths().filter(p=>row.members.includes(p.gestationalParent)).length;
    if(row.members.length+reserved>this.capacity(destination))return;
    const members=this.world.characters.filter(c=>row.members.includes(c.id));
    if(members.length!==row.members.length)return;
    const hash=createHash('sha256').update(row.id).digest('hex');
    const description=`A household moved to ${this.world.buildings[destination].name}`;
    if(!this.record(`household:${hash}:move:${day}`,'household_relocated',description,row.members.slice(0,48),
      {householdId:row.id,fromResidenceId:row.residenceId,toResidenceId:destination,reason}))return;
    row.residenceId=destination;row.lastMoveDay=day;
    for(const person of members)this.assignHome(person,destination);
  }
  syncPopulation(){
    const people=new Map(this.world.characters.map(person=>[person.id,person]));
    for(const row of this.records.values())if(row.status==='active'){
      const remaining=row.members.filter(id=>people.has(id));
      if(remaining.length!==row.members.length){
        for(const id of row.members)if(!people.has(id))this.byMember.delete(id);
        if(!remaining.length){row.status='inactive';row.endedAt=nowTime(this.world);delete row.cohabitation;}
        else {row.members=remaining;if(row.cohabitation&&!remaining.includes(row.cohabitation.moverId))delete row.cohabitation;}
      }
    }
    for(const person of people.values())if(!this.byMember.has(person.id)){
      const home=this.isResidence(person.home)?person.home:null;
      const existing=home&&[...this.records.values()].find(row=>row.status==='active'&&row.residenceId===home);
      if(existing&&this.occupancy(home)<this.capacity(home)){existing.members.push(person.id);this.byMember.set(person.id,existing);continue;}
      const residenceId=home&&!existing&&this.capacity(home)>0?home:null;
      const row={id:`household:${randomUUID()}`,status:'active',members:[person.id],residenceId,createdAt:nowTime(this.world),observedAt:nowTime(this.world),lastMoveDay:this.world.time.day};
      this.records.set(row.id,row);this.byMember.set(person.id,row);
    }
  }
  dayStarted(day){
    this.syncPopulation();
    for(const [id,value] of Object.entries(this.intent))if(day-value.lastDay>12||!this.partnerships.active.has(id))delete this.intent[id];
    const plan=planHousing(this);
    for(const move of plan.moves)this.moveHousehold(move);
    const summary=plan.moves.length?this.housingDemand():plan.summary;
    if(summary.needsHousing!==this.shortageActive){
      const milestone=summary.needsHousing?'housing_shortage':'housing_recovery';
      const message=summary.needsHousing?'The village needs more suitable homes':'Existing homes can meet village housing needs again';
      if(this.record(`housing:${milestone}:${day}`,'community_event',message,[],
        {milestone,additionalUnits:summary.additionalUnits}))this.shortageActive=summary.needsHousing;
    }
  }
  toJSON(){this.syncPopulation();return {version:1,records:[...this.records.values()],intent:this.intent,shortageActive:this.shortageActive};}
}
module.exports={Households,willingToShare};
