const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const express=require('express');
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const {Character}=require('../server/simulation/character');
const base=require('../config/default.json');
const forced={...base,mortality:{minAge:65,baseAnnualChance:1,annualIncrease:0,maxAnnualChance:1},reproduction:{...base.reproduction,dailyChance:0}};
function fixture(config=forced){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-mortality-')),file=path.join(dir,'world.json'),engine=new SimulationEngine(config,null,()=>0,new StateManager(file));
 return {dir,file,engine};
}
function family(engine){
 const [a,b]=engine.world.characters;a.birthDate={year:-79,dayOfYear:2};b.birthDate={year:-25,dayOfYear:1};
 const ha=engine.households.byMember.get(a.id),hb=engine.households.byMember.get(b.id);
 hb.status='merged';hb.endedAt={...engine.world.time};hb.mergedInto=ha.id;ha.members.push(b.id);engine.households.byMember.set(b.id,ha);b.home=ha.residenceId;
 const p={id:'family-partnership',partners:[a.id,b.id],startedDay:1};engine.partnerships.active.set(p.id,p);for(const id of p.partners)engine.partnerships.byCharacter.set(id,p);
 const marriage={id:'family-marriage',partnershipId:p.id,spouses:[a.id,b.id],status:'married',marriedAt:{...engine.world.time},marriageEventId:'family:marriage',separations:[]};
 engine.history.record({id:marriage.marriageEventId,type:'marriage',description:'A marriage began',entities:marriage.spouses.map(id=>({kind:'character',id})),metadata:{marriageId:marriage.id}});
 engine.marriages.records.push(marriage);for(const id of p.partners)engine.marriages.current.set(id,marriage);
 const house=engine.world.buildings[a.home],child=new Character({id:'child:mortality',name:'Robin',job:'dependent',personality:['quiet'],home:a.home,birthDate:{year:1,dayOfYear:1}},{x:house.door[0],y:house.door[1]});
 child.lifecycle='infant';child.parentIds=[a.id,b.id];child.schedule={};child.inside=true;child.location=a.home;child.activity='sleep';
 engine.world.characters.push(child);ha.members.push(child.id);engine.households.byMember.set(child.id,ha);
 return {a,b,child};
}
test('death persists once, removes active processing, preserves family and widows surviving spouse',async()=>{
 const f=fixture();let {engine}=f;let {a,b,child}=family(engine);let server;
 try{
  const householdId=engine.households.info(a.id).id;engine.save();
  engine=new SimulationEngine(forced,null,()=>0,new StateManager(f.file));a=engine.world.characters.find(c=>c.id===a.id);b=engine.world.characters.find(c=>c.id===b.id);child=engine.world.characters.find(c=>c.id===child.id);
  engine.world.time={day:2,hour:0,minute:0};engine.calendar.dayStarted(2);
  assert.equal(engine.world.characters.some(c=>c.id===a.id),false);assert.equal(engine.world.deceased.length,1);assert.equal(engine.world.deceased[0].ageAtDeath,80);
  assert.equal(engine.marriages.info(b.id).maritalStatus,'widowed');assert.equal(engine.marriages.info(b.id).previousSpouses[0].id,a.id);
  assert.equal(engine.partnerships.partnerOf(b.id),null);assert.equal(engine.households.info(a.id),null);assert.equal(engine.households.info(child.id).id,householdId);assert.equal(child.caregiverId,b.id);
  assert.equal(engine.history.query({type:'death'}).events.length,1);assert.ok(engine.history.since(null).events.some(e=>e.type==='death'));
  assert.equal(engine.mortality.die(a,80),false);engine.calendar.dayStarted(2);engine.tick();assert.equal(engine.history.query({type:'death'}).events.length,1);
  engine.save();engine.save();assert.equal(JSON.parse(fs.readFileSync(f.file+'.bak')).deceased[0].id,a.id);
  engine=new SimulationEngine(forced,null,()=>0,new StateManager(f.file));assert.equal(engine.marriages.info(b.id).maritalStatus,'widowed');assert.equal(engine.world.deceased[0].id,a.id);
  assert.equal(engine.history.query({type:'death'}).events[0].metadata.ageAtDeath,80);
  const app=express();app.set('engine',engine);app.use('/api',require('../server/api/routes'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const profile=await(await fetch(`http://127.0.0.1:${server.address().port}/api/character/${a.id}`)).json();
  assert.equal(profile.deceased,true);assert.equal(profile.age,80);assert.equal(profile.spouseId,b.id);assert.ok(profile.childrenIds.includes(child.id));assert.ok(profile.milestones.some(e=>e.type==='death'));
  assert.equal((await(await fetch(`http://127.0.0.1:${server.address().port}/api/town-statistics`)).json()).population,12);
  b=engine.world.characters.find(c=>c.id===b.id);child=engine.world.characters.find(c=>c.id===child.id);
  engine.mortality.die(b,25);assert.equal(child.careArrangement,'community');assert.equal(child.caregiverId,null);assert.equal(engine.households.info(child.id).residenceId,child.home);
  assert.equal(engine.world.deceased.find(c=>c.id===b.id).maritalStatusAtDeath,'widowed');assert.equal(engine.world.deceased.find(c=>c.id===b.id).previousSpouses[0].id,a.id);
  engine.save();engine=new SimulationEngine(forced,null,()=>0,new StateManager(f.file));assert.equal(engine.world.characters.find(c=>c.id===child.id).careArrangement,'community');
 }finally{if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(f.dir,{recursive:true,force:true});}
});
test('birthday risk increases with age and simulated generations eventually handle extinction',()=>{
 const f=fixture(base),{engine,dir}=f;
 try{
  assert.equal(engine.mortality.chance(64),0);assert.ok(engine.mortality.chance(85)>engine.mortality.chance(65));assert.ok(engine.mortality.chance(130)<=base.mortality.maxAnnualChance);
  for(let n=2;n<=1801;n++){engine.world.time={day:n,hour:0,minute:0};engine.calendar.dayStarted(n);}
  const deaths=engine.history.query({type:'death'}).events;assert.ok(deaths.length>0);assert.ok(new Set(deaths.map(e=>e.metadata.ageAtDeath)).size>1);
  assert.equal(engine.world.characters.length,0);assert.equal(engine.world.deceased.length,12);engine.tick();engine.save();
  const restored=new SimulationEngine(base,null,()=>0,new StateManager(f.file));assert.equal(restored.world.characters.length,0);assert.equal(restored.world.deceased.length,12);restored.tick();
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('pending pregnancies preserve a deceased non-gestational parent and cancel if the gestational parent dies',()=>{
 for(const gestational of ['survivor','deceased']){
  const f=fixture();const {engine,dir}=f,{a,b}=family(engine);
  try{
   const p={id:'pregnancy:11111111-1111-4111-8111-111111111111',parents:[a.id,b.id],gestationalParent:gestational==='deceased'?a.id:b.id,startedDay:1,dueDay:3,residenceId:b.home};
   engine.reproduction.pending.push(p);engine.world.time={day:2,hour:0,minute:0};engine.calendar.dayStarted(2);
   assert.equal(engine.reproduction.pending.length,gestational==='deceased'?0:1);
   engine.world.time={day:3,hour:0,minute:0};engine.calendar.dayStarted(3);
   const births=engine.history.query({type:'birth'}).events;
   assert.equal(births.length,gestational==='deceased'?0:1);
   if(births.length){const child=engine.world.characters.find(c=>c.id===births[0].metadata.childId);assert.deepEqual(child.parentIds,[a.id,b.id]);assert.ok(births[0].metadata.personalityInheritance.parents.some(parent=>parent.id===a.id));assert.ok(engine.world.deceased.find(c=>c.id===a.id).childrenIds.includes(child.id));engine.save();const restored=new SimulationEngine(forced,null,()=>0,new StateManager(f.file));assert.ok(restored.world.deceased.find(c=>c.id===a.id).childrenIds.includes(child.id));}
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
 }
});
test('pause and simulation speed determine birthday mortality in simulated time',()=>{
 for(const speed of [1,2,5]){
  const f=fixture(),{engine,dir}=f;let now=0;
  try{
   const a=engine.world.characters[0];a.birthDate={year:-79,dayOfYear:2};engine.world.time={day:1,hour:23,minute:59};engine.now=()=>now;engine.tick=()=>{};engine.moveCharacters=()=>{};
   engine.start();engine.setSpeed(0);now+=5000;engine.sync();assert.ok(engine.world.characters.includes(a));
   engine.setSpeed(speed);now+=engine.config.simulation.minuteInterval/speed;engine.sync();engine.stop();
   assert.equal(engine.world.deceased.length,1);assert.equal(engine.world.time.day,2);assert.equal(engine.townStatistics.page().observations.at(-1).population,12);
   engine.townStatistics.observe(2,engine.world.characters.length);assert.equal(engine.townStatistics.page().observations.at(-1).population,11);
  }finally{engine.stop();fs.rmSync(dir,{recursive:true,force:true});}
 }
});

test('inconsistent archived death data refuses to overwrite the world',()=>{
 const f=fixture(),{engine,dir,file}=f;
 try{
  const a=engine.world.characters[0];a.birthDate={year:-79,dayOfYear:2};engine.world.time={day:2,hour:0,minute:0};engine.calendar.dayStarted(2);engine.save();
  const store=new StateManager(file),saved=store.load();saved.deceased[0].ageAtDeath++;store.saveRaw(saved);const before=fs.readFileSync(file,'utf8');
  assert.throws(()=>new SimulationEngine(forced,null,()=>0,new StateManager(file)),/inconsistent death history/);assert.equal(fs.readFileSync(file,'utf8'),before);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
