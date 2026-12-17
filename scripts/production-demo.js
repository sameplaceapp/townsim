#!/usr/bin/env node
// Controlled temporary world: no production data or running server is touched.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.LLM_BASE_URL='';process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const config=require('../config/default.json');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-production-demo-'));let now=0,engine;
try{
 const file=path.join(dir,'state.json');
 function setup(){const e=new SimulationEngine(config,null,()=>now,new StateManager(file));e.scheduler.evaluate=()=>[];e.needsManager.decayAll=()=>{};e.needsManager.checkCritical=()=>null;e.actionManager.handleSchedule=()=>null;return e;}
 engine=setup();
 for(const id of ['frank','leo']){const c=engine.world.characters.find(person=>person.id===id),building=engine.world.buildings[c.workplace];c.pos={x:building.door[0],y:building.door[1]};c.location=c.workplace;c.inside=true;c.path=[];c.needs.hunger=0;c.needs.energy=0;engine.actionManager.assignAction(c,{type:'work'});}
 engine.start();now+=5*config.simulation.tickInterval;engine.sync();engine.stop();
 const before={food:engine.inventories.total('food'),workers:engine.world.characters.filter(c=>['frank','leo'].includes(c.id)).map(c=>({name:c.name,job:c.job,location:c.location,activity:c.activity}))};
 engine.save();engine=setup();engine.start();now+=config.simulation.tickInterval;engine.sync();engine.stop();engine.save();
 const after={food:engine.inventories.total('food'),production:engine.production.summary(),workers:engine.world.characters.filter(c=>['frank','leo'].includes(c.id)).map(c=>({name:c.name,activity:c.activity}))};
 engine=setup();console.log(JSON.stringify({note:'Temporary world; automatically removed',beforeRestart:before,afterWork:after,afterSecondRestart:{food:engine.inventories.total('food'),production:engine.production.summary()}},null,2));
}finally{engine?.stop();fs.rmSync(dir,{recursive:true,force:true})}
