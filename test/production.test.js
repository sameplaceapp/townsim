const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const config=require('../config/default.json');
function fixture(settings=config){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-production-')),file=path.join(dir,'state.json');let now=0;
 const make=()=>new SimulationEngine(settings,null,()=>now,new StateManager(file));
 let engine=make();
 function quiet(e){e.scheduler.evaluate=()=>[];e.needsManager.decayAll=()=>{};e.needsManager.checkCritical=()=>null;e.actionManager.handleSchedule=()=>null;e.lastScheduleHour=e.world.time.hour;}
 quiet(engine);
 return {dir,file,make,quiet,get engine(){return engine},set engine(value){engine=value},advance(ticks,speed=1){now+=ticks*settings.simulation.tickInterval/speed;engine.sync();}};
}
function work(engine,id){const c=engine.world.characters.find(c=>c.id===id),b=engine.world.buildings[c.workplace];c.pos={x:b.door[0],y:b.door[1]};c.location=c.workplace;c.inside=true;c.path=[];c.needs.hunger=0;c.needs.energy=0;engine.actionManager.assignAction(c,{type:'work'});return c;}

test('farm and dock work produce food identically at all speeds, and pause stops production',()=>{
 for(const speed of [1,2,5]){
  const f=fixture(),e=f.engine;
  try{
   work(e,'frank');work(e,'leo');e.start();e.setSpeed(speed);
   try{
    f.advance(6,speed);assert.equal(e.inventories.total('food'),2);
    assert.deepEqual(e.production.summary().byJob,{farmer:{resource:'food',quantity:1},fisherman:{resource:'food',quantity:1}});
    work(e,'frank');e.setSpeed(0);f.advance(10,speed);assert.equal(e.inventories.total('food'),2);
    e.setSpeed(speed);f.advance(6,speed);assert.equal(e.inventories.total('food'),3);
   }finally{e.stop();}
  }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
 }
});

test('only eligible adults actively working at the correct location produce, and full storage blocks output',()=>{
 const f=fixture(),e=f.engine;
 try{
  const c=work(e,'frank');e.start();
  try{
   c.lifecycle='child';f.advance(6);assert.equal(e.inventories.total('food'),0);
   work(e,'henry');f.advance(6);assert.equal(e.inventories.total('wood'),0);
   c.lifecycle='adult';work(e,'frank');c.inside=false;f.advance(6);assert.equal(e.inventories.total('food'),0);
   work(e,'frank');c.location='docks';f.advance(6);assert.equal(e.inventories.total('food'),0);
   e.production.foodAvailable=()=>true;work(e,'frank');c.needs.hunger=9;f.advance(6);assert.equal(e.inventories.total('food'),0);
   assert.equal(e.inventories.add('village:willowbrook','stone',1000),true);
   work(e,'frank');f.advance(6);assert.equal(e.inventories.total('food'),0);
   assert.deepEqual(e.production.summary().byJob,{});
  }finally{e.stop();}
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('partial work and daily output survive restart without being counted twice',()=>{
 const f=fixture();let e=f.engine;
 try{
  work(e,'frank');e.start();f.advance(5);e.stop();assert.equal(e.inventories.total('food'),0);e.save();
  e=f.make();f.engine=e;f.quiet(e);e.start();
  try{f.advance(1);assert.equal(e.inventories.total('food'),1);e.production.tick(e.world.characters);assert.equal(e.inventories.total('food'),1);}
  finally{e.stop();}
  e.save();e=f.make();assert.equal(e.inventories.total('food'),1);assert.equal(e.production.summary().byJob.farmer.quantity,1);
  const legacy=new StateManager(f.file).load();delete legacy.production;new StateManager(f.file).saveRaw(legacy);
  e=f.make();assert.equal(e.inventories.total('food'),1);assert.deepEqual(e.production.summary().byJob,{});
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('an eligible hungry worker can still produce when the town has no food',()=>{
 const f=fixture(),e=f.engine;
 try{
  const c=work(e,'frank');c.needs.hunger=9;e.start();
  try{f.advance(6);assert.equal(e.inventories.total('food'),1);}
  finally{e.stop();}
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('daily renewable workplace limit is configurable and resets on the next day',()=>{
 const custom={...config,production:{jobs:{farmer:{resource:'food',workplace:'farm',minutesPerUnit:60,dailyLimit:1}}}};
 const f=fixture(custom),e=f.engine;
 try{e.start();try{
  work(e,'frank');f.advance(6);work(e,'frank');f.advance(6);assert.equal(e.inventories.total('food'),1);
  e.world.time={day:2,hour:8,minute:0};e.lastScheduleHour=8;work(e,'frank');f.advance(6);assert.equal(e.inventories.total('food'),2);
 }finally{e.stop();}}finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('three simulated workdays produce the same expected output at every speed',()=>{
 for(const speed of [1,2,5]){
  const f=fixture(),e=f.engine;
  try{e.start();e.setSpeed(speed);try{
   for(let day=1;day<=3;day++){
    work(e,'frank');work(e,'leo');f.advance(6,speed);
    assert.equal(e.inventories.total('food'),day*2);
    f.advance(138,speed);
   }
   assert.equal(e.world.time.day,4);
  }finally{e.stop();}}finally{fs.rmSync(f.dir,{recursive:true,force:true});}
 }
});

test('ordinary headless worlds produce food through existing schedules without AI', {timeout:60000},t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-production-natural-'));const oldRandom=Math.random,oldUrl=process.env.LLM_BASE_URL;let seed=1,now=0,e;
 try{
  process.env.LLM_BASE_URL='';Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  e=new SimulationEngine(config,null,()=>now,new StateManager(path.join(dir,'world.json')));e.stateManager.saveRaw=()=>{};
  e.start();now+=10*1440*config.simulation.minuteInterval;e.sync();e.stop();
  t.diagnostic(`${e.inventories.total('food')} food units remain after 10 simulation days`);
  assert.ok(e.inventories.total('food')>0,`no production after 10 days: ${JSON.stringify(e.production.summary())}`);
  assert.equal(e.inventories.total('wood'),0);assert.equal(e.inventories.total('stone'),0);assert.equal(e.stats.llmCalls,0);
 }finally{e?.stop();Math.random=oldRandom;if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;fs.rmSync(dir,{recursive:true,force:true});}
});
