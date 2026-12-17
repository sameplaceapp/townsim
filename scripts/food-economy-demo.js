#!/usr/bin/env node
// A controlled temporary world; never reads or writes an existing save.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.LLM_BASE_URL='';process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const {SimulationEngine}=require('../server/simulation/engine'),{StateManager}=require('../server/persistence/stateManager');
const {DEFAULT_OWNER}=require('../server/resources/inventories'),{PANTRY}=require('../server/resources/foodEconomy');
const base=require('../config/default.json'),config={...base,foodEconomy:{portionsPerUnit:1,transferBatch:1}};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-food-demo-'));let now=0,engine;
try{
 const file=path.join(dir,'world.json');function load(){const e=new SimulationEngine(config,null,()=>now,new StateManager(file));e.scheduler.evaluate=()=>[];e.actionManager.handleSchedule=()=>null;e.needsManager.checkCritical=()=>null;return e;}
 engine=load();for(const c of engine.world.characters){c.activity='idle';c.activityData={ticksRemaining:0};c.path=[];}
 const worker=engine.world.characters.find(c=>c.job==='farmer'),farm=engine.world.buildings[worker.workplace];worker.pos={x:farm.door[0],y:farm.door[1]};worker.location=worker.workplace;worker.inside=true;worker.needs.hunger=0;worker.needs.energy=0;engine.actionManager.assignAction(worker,{type:'work'});
 function advance(ticks){engine.start();now+=ticks*config.simulation.tickInterval;engine.sync();engine.stop();}
 advance(6);const afterProduction={villageFood:engine.inventories.get(DEFAULT_OWNER).quantities.food,production:engine.production.summary()};
 const alice=engine.world.characters.find(c=>c.id==='alice');alice.needs.hunger=7;engine.actionManager.assignAction(alice,{type:'eat'});advance(3);
 const afterMeal={aliceHunger:alice.needs.hunger,warehouse:engine.inventories.get(DEFAULT_OWNER),pantry:engine.inventories.get(PANTRY),food:engine.foodEconomy.summary()};
 const bob=engine.world.characters.find(c=>c.id==='bob');bob.needs.hunger=7;engine.actionManager.assignAction(bob,{type:'eat'});advance(3);
 const shortage={bobHunger:bob.needs.hunger,food:engine.foodEconomy.summary()};engine.save();engine=load();
 console.log(JSON.stringify({note:'Temporary world, with one meal per food unit for demonstration',afterProduction,afterMeal,shortage,afterRestart:{food:engine.foodEconomy.summary(),inventory:engine.inventories.totals()}},null,2));
}finally{engine?.stop();fs.rmSync(dir,{recursive:true,force:true})}
