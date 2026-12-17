const {createHash}=require('node:crypto');
const {ageOnDate}=require('./aging');
const {isAdult}=require('./development');
const defaults={minAge:65,baseAnnualChance:0.03,annualIncrease:0.012,maxAnnualChance:0.45};
class Mortality {
  constructor(engine,configured){
    this.engine=engine;this.config={...defaults,...configured};
    for(const key of Object.keys(defaults)){
      const env='MORTALITY_'+key.replace(/[A-Z]/g,c=>'_'+c).toUpperCase();
      if(process.env[env]!==undefined){if(!process.env[env].trim())throw new Error(`Invalid mortality setting: ${env}`);this.config[key]=Number(process.env[env]);}
    }
    const c=this.config;
    if(!Number.isSafeInteger(c.minAge)||c.minAge<18||![c.baseAnnualChance,c.annualIncrease,c.maxAnnualChance].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||c.baseAnnualChance>c.maxAnnualChance)throw new Error('Invalid mortality configuration');
  }
  chance(age){const c=this.config;return age<c.minAge?0:Math.min(c.maxAnnualChance,c.baseAnnualChance+(age-c.minAge)*c.annualIncrease);}
  dayStarted(date){
    const {world,worldId}=this.engine;
    for(const char of [...world.characters]){
      if(char.birthDate.dayOfYear!==date.dayOfYear)continue;
      const age=ageOnDate(char.birthDate,date),chance=this.chance(age);
      if(!chance)continue;
      const roll=createHash('sha256').update(JSON.stringify([worldId,char.id,date.year,'natural-death'])).digest().readUInt32BE(0)/0x100000000;
      if(roll<chance)this.die(char,age);
    }
  }
  die(char,age){
    const e=this.engine,{world,history,marriages,partnerships,households,reproduction}=e;
    if(!world.characters.includes(char))return false;
    const time={...world.time},marriage=marriages.current.get(char.id),partnership=partnerships.byCharacter.get(char.id),maritalInfo=marriages.info(char.id);
    const spouseId=marriage?.spouses.find(id=>id!==char.id)||null,partnerId=partnership?.partners.find(id=>id!==char.id)||null;
    const children=[...world.characters,...world.deceased].filter(c=>c.parentIds?.includes(char.id)).map(c=>c.id);
    const eventId=`death:${createHash('sha256').update(char.id).digest('hex')}`;
    const relatives=[...new Set([spouseId,partnerId,...(char.parentIds||[]),...children].filter(Boolean))];
    const household=households.byMember.get(char.id);
    const archived={...structuredClone(char),deceased:true,ageAtDeath:age,diedAt:time,deathEventId:eventId,spouseAtDeath:spouseId,partnerAtDeath:partnerId,maritalStatusAtDeath:maritalInfo.maritalStatus,previousSpouses:maritalInfo.previousSpouses,childrenIds:children,householdAtDeath:household?.id||null};
    history.record({id:eventId,type:'death',description:`${char.name} died of natural causes`,entities:[{kind:'character',id:char.id},...relatives.slice(0,49).map(id=>({kind:'character',id}))],metadata:{characterId:char.id,name:char.name,ageAtDeath:age,cause:'natural causes',parentIds:char.parentIds||[],childrenIds:children,spouseId,partnerId,marriageId:marriage?.id||null}});
    if(marriage)marriages.widow(char.id,eventId);
    if(partnership){
      partnerships.active.delete(partnership.id);for(const id of partnership.partners)partnerships.byCharacter.delete(id);
      marriages.forgetPartnership(partnership.id);delete households.intent[partnership.id];
    }
    partnerships.clearCourtships([char.id]);delete partnerships.cooldowns[char.id];
    if(household?.cohabitation)delete household.cohabitation;
    if(e.dramaEngine){
      const ended=e.dramaEngine.activeStorylines.filter(s=>s.participants.includes(char.id));
      e.dramaEngine.activeStorylines=e.dramaEngine.activeStorylines.filter(s=>!s.participants.includes(char.id));
      for(const story of ended){story.phase='aftermath';story.resolved=true;story.resolutionDay=world.time.day;story.outcome=`Concluded after ${char.name}'s death`;e.dramaEngine.resolvedStorylines.push(story);}
      delete e.dramaEngine.characterDrama[char.id];delete e.dramaEngine.gossipNetwork[char.id];
    }
    reproduction.pending=reproduction.pending.filter(p=>p.gestationalParent!==char.id);
    world.deceased.push(archived);world.characters=world.characters.filter(c=>c.id!==char.id);
    households.syncPopulation();
    // Children stay in their existing household, with a surviving household adult
    // when possible; otherwise the community is the temporary caregiver.
    if(household?.status==='active'){
      const members=household.members.map(id=>world.characters.find(c=>c.id===id)).filter(Boolean);
      const adults=members.filter(isAdult);
      for(const child of members.filter(c=>!isAdult(c))){
        const caregiver=adults.find(c=>child.parentIds?.includes(c.id))||adults[0];
        child.caregiverId=caregiver?.id||null;child.careArrangement=caregiver?'household':'community';
      }
    }
    for(const survivor of world.characters)if(relatives.includes(survivor.id))survivor.addMemory(`remembered.${char.id}.t${world.tick}`);
    e.propertyOwnership.settleEstate(archived, e.family);
    return true;
  }
}
module.exports={Mortality};
