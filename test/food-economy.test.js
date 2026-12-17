const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');
const {DEFAULT_OWNER}=require('../server/resources/inventories');const {PANTRY}=require('../server/resources/foodEconomy');
const config=require('../config/default.json');
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-food-')),file=path.join(dir,'world.json');let now=0,engine;
 function load(){engine=new SimulationEngine(config,null,()=>now,new StateManager(file));engine.scheduler.evaluate=()=>[];engine.actionManager.handleSchedule=()=>null;engine.needsManager.checkCritical=()=>null;return engine;}
 load();for(const c of engine.world.characters){c.activity='idle';c.activityData={ticksRemaining:0};c.path=[];}
 return {dir,file,load,get engine(){return engine},advance(ticks,speed=1){now+=ticks*config.simulation.tickInterval/speed;engine.sync();}};}
function eat(e,id){const c=e.world.characters.find(x=>x.id===id);c.needs.hunger=7;c.path=[];e.actionManager.assignAction(c,{type:'eat'});return c;}

test('one meal uses one portion, transfers food atomically and survives restart without double consumption',()=>{
 const f=fixture();let e=f.engine;try{
  e.inventories.add(DEFAULT_OWNER,'food',10);const c=eat(e,'alice');e.start();f.advance(1);e.stop();
  assert.equal(e.inventories.get(DEFAULT_OWNER).quantities.food,6);assert.equal(e.inventories.get(PANTRY).quantities.food,3);
  assert.equal(e.inventories.total('food'),9);assert.equal(e.foodEconomy.portions,47);assert.equal(e.foodEconomy.daily.served,1);
  const after=c.needs.hunger;assert.ok(after<7);e.save();e=f.load();e.start();f.advance(2);e.stop();
  assert.equal(e.foodEconomy.portions,47);assert.equal(e.foodEconomy.daily.served,1);assert.equal(e.inventories.total('food'),9);
  assert.ok(e.world.characters.find(x=>x.id==='alice').needs.hunger<after);
  e.save();const r=f.load();assert.equal(r.foodEconomy.portions,47);assert.equal(r.inventories.total('food'),9);
  const backup=JSON.parse(fs.readFileSync(f.file+'.bak','utf8'));assert.equal(backup.foodEconomy.portions,47);
  const changed=new SimulationEngine({...config,foodEconomy:{portionsPerUnit:1,transferBatch:1}},null,()=>0,new StateManager(f.file));
  assert.equal(changed.foodEconomy.portionsPerUnit,48);assert.equal(changed.foodEconomy.portions,47);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('older saves receive a pantry without losing existing food or residents',()=>{
 const f=fixture();let e=f.engine;try{
  e.inventories.add(DEFAULT_OWNER,'food',5);const ids=e.world.characters.map(c=>c.id);e.save();
  const state=new StateManager(f.file).load();delete state.foodEconomy;
  state.inventories.inventories=state.inventories.inventories.filter(item=>item.ownerId!==PANTRY);
  new StateManager(f.file).saveRaw(state);e=f.load();
  assert.equal(e.inventories.total('food'),5);assert.ok(e.inventories.get(PANTRY));assert.deepEqual(e.world.characters.map(c=>c.id),ids);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('no stock means no imaginary hunger recovery, and the same eating attempt is counted only once',()=>{
 const f=fixture(),e=f.engine;try{
  const c=eat(e,'alice');e.start();f.advance(3);e.stop();
  assert.ok(c.needs.hunger>7);assert.equal(e.foodEconomy.daily.unmet,1);assert.equal(e.inventories.total('food'),0);
  assert.equal(e.foodEconomy.summary().shortage,true);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('a blocked pantry cannot report inaccessible warehouse food as available',()=>{
 const f=fixture(),e=f.engine;try{
  e.inventories.add(DEFAULT_OWNER,'food',1);e.inventories.add(PANTRY,'wood',12);
  assert.equal(e.foodEconomy.canServe(),false);assert.equal(e.foodEconomy.summary().shortageReason,'pantry_full');
  const c=eat(e,'alice');e.start();f.advance(3);e.stop();
  assert.ok(c.needs.hunger>7);assert.equal(e.foodEconomy.daily.unmet,1);assert.equal(e.inventories.total('food'),1);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}
});

test('food use respects pause and all simulation speeds',()=>{
 for(const speed of [1,2,5]){const f=fixture(),e=f.engine;try{
  e.inventories.add(DEFAULT_OWNER,'food',1);eat(e,'alice');e.start();e.setSpeed(0);f.advance(6,speed);
  assert.equal(e.foodEconomy.daily.served,0);e.setSpeed(speed);f.advance(3,speed);e.stop();
  assert.equal(e.foodEconomy.daily.served,1);assert.equal(e.foodEconomy.portions,47);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}}
});

test('sustained shortage and recovery enter history once and survive reload',()=>{
 const f=fixture();let e=f.engine;try{
  for(let day=1;day<=3;day++){e.world.time={day,hour:12,minute:0};e.foodEconomy.daily={day,served:0,unmet:3,transferred:0,opened:0};e.world.time={day:day+1,hour:0,minute:0};e.foodEconomy.dayStarted(day+1);}
  assert.equal(e.foodEconomy.shortageActive,true);assert.equal(e.history.toJSON().events.filter(x=>x.metadata.milestone==='food_shortage').length,1);
  e.save();e=f.load();e.foodEconomy.daily={day:4,served:4,unmet:0,transferred:0,opened:0};e.world.time={day:5,hour:0,minute:0};e.foodEconomy.dayStarted(5);e.foodEconomy.dayStarted(5);
  assert.equal(e.foodEconomy.shortageActive,false);assert.equal(e.history.toJSON().events.filter(x=>x.metadata.milestone==='food_recovery').length,1);
  e.save();e=f.load();assert.equal(e.history.toJSON().events.filter(x=>x.metadata.milestone==='food_recovery').length,1);
 }finally{e.stop();fs.rmSync(f.dir,{recursive:true,force:true});}
});
