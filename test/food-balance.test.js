const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');const base=require('../config/default.json');

test('unattended normal, surplus and shortage scenarios conserve food and continue without AI',{timeout:60000},t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-food-balance-')),oldRandom=Math.random,oldUrl=process.env.LLM_BASE_URL,oldLimit=process.env.LLM_DAILY_LIMIT;let engine;
 try{
  process.env.LLM_BASE_URL='';process.env.LLM_DAILY_LIMIT='0';
  for(const scenario of ['normal','surplus','shortage']){
   let seed=1,now=0,served=0,unmet=0,opened=0,produced=0;
   Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
   const config=scenario==='shortage'?{...base,production:{jobs:{}}}:base;
   engine=new SimulationEngine(config,null,()=>now,new StateManager(path.join(dir,`${scenario}.json`)));engine.stateManager.saveRaw=()=>{};
   const initial=scenario==='surplus'?30:0;if(initial)engine.inventories.add('village:willowbrook','food',initial);
   const prepare=engine.foodEconomy.prepare.bind(engine.foodEconomy);engine.foodEconomy.prepare=characters=>{const d=engine.foodEconomy.daily,b=[d.served,d.unmet,d.opened];prepare(characters);served+=d.served-b[0];unmet+=d.unmet-b[1];opened+=d.opened-b[2];};
   const add=engine.inventories.add.bind(engine.inventories);engine.inventories.add=(owner,id,amount,...rest)=>{const result=add(owner,id,amount,...rest);if(result&&id==='food')produced+=amount;return result;};
   engine.start();now=15*1440*config.simulation.minuteInterval;engine.sync();engine.stop();
   assert.equal(engine.inventories.total('food')+opened,initial+produced);
   assert.equal(served+engine.foodEconomy.portions,opened*engine.foodEconomy.portionsPerUnit);
   assert.equal(engine.stats.llmCalls,0);
   if(scenario==='normal'){assert.ok(produced>0&&served>0);assert.ok(served>unmet*5,'normal town experienced persistent shortages');}
   if(scenario==='surplus'){assert.ok(served>0);assert.ok(engine.inventories.total('food')>0);}
   if(scenario==='shortage'){assert.equal(served,0);assert.ok(unmet>0);assert.equal(engine.inventories.total('food'),0);assert.ok(engine.foodEconomy.shortageActive);}
   t.diagnostic(`${scenario}: ${produced} food produced, ${served} meals served, ${unmet} unavailable, ${engine.inventories.total('food')} food units left`);
  }
 }finally{engine?.stop();Math.random=oldRandom;if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;if(oldLimit===undefined)delete process.env.LLM_DAILY_LIMIT;else process.env.LLM_DAILY_LIMIT=oldLimit;fs.rmSync(dir,{recursive:true,force:true});}
});
