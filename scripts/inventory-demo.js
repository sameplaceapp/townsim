#!/usr/bin/env node
// Disposable example: no existing world file or running server is touched.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
process.env.LLM_BASE_URL='';process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const {DEFAULT_OWNER}=require('../server/resources/inventories');
const config=require('../config/default.json');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-inventory-demo-'));
try {
 const file=path.join(dir,'world.json');let engine=new SimulationEngine(config,null,()=>0,new StateManager(file));
 const buildingId=Object.keys(engine.world.buildings)[0],store=`building:${buildingId}`;
 engine.inventories.create(store,10);
 if(!engine.inventories.add(DEFAULT_OWNER,'food',8,'demo:add')||!engine.inventories.transfer(DEFAULT_OWNER,store,'food',3,'demo:move'))throw Error('Demo transaction failed');
 const rejected=engine.inventories.transfer(DEFAULT_OWNER,store,'food',8,'demo:overfill');
 engine.save();engine=new SimulationEngine(config,null,()=>0,new StateManager(file));
 console.log(JSON.stringify({note:'Temporary world; automatically removed after this demo',village:engine.inventories.get(DEFAULT_OWNER),building:engine.inventories.get(store),totals:engine.inventories.totals(),overCapacityTransferRejected:!rejected,duplicateRejected:!engine.inventories.add(DEFAULT_OWNER,'food',8,'demo:add')},null,2));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
