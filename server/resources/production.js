const {isAdult}=require('../simulation/development');
const {DEFAULT_OWNER}=require('./inventories');

// One unit per hour of actual work, capped per location each simulation day.
const DEFAULT_JOBS=Object.freeze({
  farmer:{resource:'food',workplace:'farm',minutesPerUnit:60,dailyLimit:4},
  fisherman:{resource:'food',workplace:'docks',minutesPerUnit:60,dailyLimit:4}
});
class Production {
  constructor(world,inventories,config,saved) {
    this.world=world;this.inventories=inventories;this.jobs=config?.jobs || DEFAULT_JOBS;
    this.tickDuration=world.config.simulation.tickInterval;
    this.minuteDuration=world.config.simulation.minuteInterval;
    if(!Number.isSafeInteger(this.tickDuration)||this.tickDuration<1||!Number.isSafeInteger(this.minuteDuration)||this.minuteDuration<1)throw new Error('Invalid production tick length');
    for(const [job,rule] of Object.entries(this.jobs)) {
      if(!job||!rule||!['food','wood','stone'].includes(rule.resource)||typeof rule.workplace!=='string'||!rule.workplace||
         !Number.isSafeInteger(rule.minutesPerUnit)||rule.minutesPerUnit<1||!Number.isSafeInteger(rule.minutesPerUnit*this.minuteDuration+this.tickDuration)||!Number.isSafeInteger(rule.dailyLimit)||rule.dailyLimit<0)throw new Error('Invalid production configuration');
    }
    this.lastTick=world.tick;this.progress=Object.create(null);this.daily={day:world.time.day,byJob:{}};
    if(saved===undefined)return;
    if(!saved||saved.version!==1||!Number.isSafeInteger(saved.lastTick)||saved.lastTick<0||saved.lastTick>world.tick||
       !saved.progress||typeof saved.progress!=='object'||Array.isArray(saved.progress)||!saved.daily||
       !Number.isSafeInteger(saved.daily.day)||saved.daily.day<1||saved.daily.day>world.time.day||
       !saved.daily.byJob||typeof saved.daily.byJob!=='object'||Array.isArray(saved.daily.byJob))throw new Error('Invalid production state');
    for(const [id,entry] of Object.entries(saved.progress)){
      if(!id||!entry||typeof entry.job!=='string'||!Number.isSafeInteger(entry.elapsed)||entry.elapsed<0)throw new Error('Invalid production progress');
      this.progress[id]={job:entry.job,elapsed:entry.elapsed};
    }
    for(const [job,value] of Object.entries(saved.daily.byJob)){
      if(!job||!Number.isSafeInteger(value)||value<0)throw new Error('Invalid production totals');
    }
    this.lastTick=saved.lastTick;this.daily=structuredClone(saved.daily);
  }
  tick(characters) {
    if(this.world.tick<=this.lastTick)return;
    this.lastTick=this.world.tick;
    if(this.daily.day!==this.world.time.day){
      this.daily={day:this.world.time.day,byJob:{}};
      const active=new Set(characters.map(character=>character.id));
      for(const id of Object.keys(this.progress))if(!active.has(id))delete this.progress[id];
    }
    for(const c of characters){
      const rule=this.jobs[c.job];
      if(!rule||!isAdult(c)||c.activity!=='work'||!Number.isSafeInteger(c.activityData?.ticksRemaining)||c.activityData.ticksRemaining<=0||c.path?.length||
         !c.inside||c.location!==rule.workplace||c.workplace!==rule.workplace||this.world.buildings[rule.workplace]?.type!=='workplace'||
         (c.needs.hunger>=this.world.config.needs.criticalThresholds.hunger && (!this.foodAvailable || this.foodAvailable()))||c.needs.energy>=this.world.config.needs.criticalThresholds.energy)continue;
      const used=this.daily.byJob[c.job]||0;if(used>=rule.dailyLimit)continue;
      let entry=this.progress[c.id];if(!entry||entry.job!==c.job)entry=this.progress[c.id]={job:c.job,elapsed:0};
      // Do not bank unbounded work if production rates change or storage is full.
      const required=rule.minutesPerUnit*this.minuteDuration;
      entry.elapsed=Math.min(entry.elapsed,required-1)+this.tickDuration;
      while(entry.elapsed>=required){
        entry.elapsed-=required;
        if((this.daily.byJob[c.job]||0)>=rule.dailyLimit)break;
        if(!this.inventories.add(DEFAULT_OWNER,rule.resource,1))break;
        this.daily.byJob[c.job]=(this.daily.byJob[c.job]||0)+1;
      }
    }
  }
  summary(){const result={};if(this.daily.day===this.world.time.day)for(const [job,amount] of Object.entries(this.daily.byJob))if(this.jobs[job])result[job]={resource:this.jobs[job].resource,quantity:amount};return {day:this.world.time.day,byJob:result};}
  toJSON(){return {version:1,lastTick:this.lastTick,progress:structuredClone(this.progress),daily:structuredClone(this.daily)};}
}
module.exports={Production,DEFAULT_JOBS};
