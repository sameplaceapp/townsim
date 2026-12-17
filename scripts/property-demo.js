#!/usr/bin/env node
// A temporary world: never reads or writes a real world save.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.LLM_BASE_URL='';process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const {SimulationEngine}=require('../server/simulation/engine'),{StateManager}=require('../server/persistence/stateManager');
const config=require('../config/default.json'),dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-property-demo-'));
try{
 const file=path.join(dir,'world.json');let e=new SimulationEngine(config,null,()=>0,new StateManager(file));
 const before={owner:e.propertyOwnership.info('alice_house').displayOwner,occupants:[...e.households.records.values()].filter(h=>h.status==='active'&&h.residenceId==='alice_house').flatMap(h=>h.members)};
 e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'demo-transfer');
 const after={owner:e.propertyOwnership.info('alice_house').displayOwner,occupants:[...e.households.records.values()].filter(h=>h.status==='active'&&h.residenceId==='alice_house').flatMap(h=>h.members)};
 e=new SimulationEngine(config,null,()=>0,new StateManager(file));
 console.log(JSON.stringify({note:'Temporary world removed after demonstration',before,after,afterRestart:{ownership:e.propertyOwnership.info('alice_house'),history:e.history.query({type:'property_transferred'}).events.length}},null,2));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
