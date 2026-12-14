const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const {ActionManager}=require('../server/simulation/actions');
const {LLMClient}=require('../server/llm/client');
const {NeedsManager}=require('../server/simulation/needs');
const config=require('../config/default.json');
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-startup-'));return {dir,file:path.join(dir,'world.json')};}
function make(file,now=()=>0){return new SimulationEngine(config,null,now,new StateManager(file));}
test('fresh world schedules and decides at 06:00 without advancing the clock or processing a tick',()=>{
 const {dir,file}=fixture(),original=ActionManager.prototype.handleSchedule,originalDecay=NeedsManager.prototype.decayAll,calls=[];let decays=0;
 ActionManager.prototype.handleSchedule=function(char,hour){calls.push([char.id,hour]);return original.call(this,char,hour);};
 NeedsManager.prototype.decayAll=function(chars){decays++;return originalDecay.call(this,chars);};
 let engine,now=0;
 try {
  engine=make(file,()=>now);const state=engine.getState();
  assert.deepEqual(state.time,{day:1,hour:6,minute:0});assert.equal(state.tick,0);assert.equal(engine.stats.totalTicks,0);
  assert.equal(engine.minuteProgress,0);assert.equal(engine.logicProgress,0);assert.equal(engine.movementProgress,0);assert.equal(engine.lastScheduleHour,6);
  assert.equal(decays,0);
  assert.equal(engine.history.count(),0);assert.equal(state.characters.length,12);
  for(const c of engine.world.characters){
   assert.equal(c.inside,true);assert.equal(c.location,c.home);assert.deepEqual(c.pos,{x:engine.world.buildings[c.home].door[0],y:engine.world.buildings[c.home].door[1]});
   assert.deepEqual(c.path,[]);assert.equal(c.walking,false);assert.ok(['eat','relax','think'].includes(c.activity));assert.ok(c.activityData.ticksRemaining>0);
   assert.ok(c.needs.hunger>=2&&c.needs.hunger<5);assert.ok(c.needs.energy>=1&&c.needs.energy<3);
  }
  assert.equal(calls.filter(([,h])=>h===6).length,12);
  engine.start();now+=config.simulation.tickInterval;engine.sync();
  assert.equal(engine.world.tick,1);assert.equal(engine.world.time.minute,10);assert.equal(calls.filter(([,h])=>h===6).length,12);
 } finally {if(engine)engine.stop();ActionManager.prototype.handleSchedule=original;NeedsManager.prototype.decayAll=originalDecay;fs.rmSync(dir,{recursive:true,force:true});}
});
test('morning fallback at home and outdoors does not use the nighttime return-home action',()=>{
 const {dir,file}=fixture();const original=Math.random;
 try {
  const engine=make(file),c=engine.world.characters[0];Math.random=()=>0;
  for(const minute of [0,30,40,59]){engine.world.time={day:1,hour:6,minute};c.inside=true;c.location=c.home;
   assert.ok(['eat','relax','think'].includes(engine.llmBatcher.generateFallback(c).action.type));}
  engine.world.time.minute=59;assert.notEqual(engine.llmBatcher.generateFallback(c).action.type,'eat');
  c.inside=false;c.location=null;c.pos={x:0,y:0};c.needs.social=0;c.needs.fun=0;
  const action=engine.llmBatcher.generateFallback(c).action;assert.ok(['wander','explore','goto'].includes(action.type));assert.notEqual(action.target,c.home);
 } finally {Math.random=original;fs.rmSync(dir,{recursive:true,force:true});}
});
test('morning movement, pause and speed settings use the existing movement interval',()=>{
 for(const speed of [1,2,5]){
  const {dir,file}=fixture();let now=0,engine;
  try {
   engine=make(file,()=>now);const c=engine.world.characters[0];engine.world.grid=engine.world.grid.map(row=>row.map(()=>0));
   engine.world.buildings[c.home].door=[1,1];c.pos={x:1,y:1};c.location=c.home;c.inside=true;
   engine.world.buildings.test_destination={id:'test_destination',door:[4,1]};
   engine.actionManager.assignAction(c,{type:'goto',target:'test_destination'});assert.equal(c.path.length,3);
   engine.start();engine.setSpeed(0);now+=config.simulation.movementInterval;engine.sync();assert.deepEqual(c.pos,{x:1,y:1});assert.equal(engine.world.tick,0);
   engine.setSpeed(speed);now+=(config.simulation.movementInterval-1)/speed;engine.sync();assert.deepEqual(c.pos,{x:1,y:1});
   now+=2/speed;engine.sync();assert.deepEqual(c.pos,{x:2,y:1});assert.equal(engine.world.tick,0);
  } finally {if(engine)engine.stop();fs.rmSync(dir,{recursive:true,force:true});}
 }
});
test('the normal 07:00 schedule assigns work destinations after the initial morning',()=>{
 const {dir,file}=fixture();let now=0,engine;
 try {
  engine=make(file,()=>now);
  const evaluate=engine.scheduler.evaluate.bind(engine.scheduler);
  engine.scheduler.evaluate=(chars,world)=>world.time.hour===7?chars.map(character=>({character,reason:'encounter'})):evaluate(chars,world);
  engine.llmBatcher.decide=decisions=>decisions.map(({character})=>({character,action:{type:'idle'}}));
  engine.start();now+=60*config.simulation.minuteInterval;engine.sync();
  assert.deepEqual(engine.world.time,{day:1,hour:7,minute:0});assert.equal(engine.lastScheduleHour,7);
  for(const c of engine.world.characters){assert.ok(c.activity==='goto'||c.activity==='work',`${c.name}: ${c.activity}`);if(c.activity==='goto')assert.equal(c.activityData.destination,c.workplace);}
 } finally {if(engine)engine.stop();fs.rmSync(dir,{recursive:true,force:true});}
});
test('existing saves retain location, actions, paths, schedules and fractional timing at restart',()=>{
 const {dir,file}=fixture();let now=0,engine;
 try {
  engine=make(file,()=>now);const c=engine.world.characters[0];c.pos={x:4,y:8};c.inside=false;c.location=null;c.activity='goto';c.activityData={destination:'park',then:'relax',ticksRemaining:2};c.path=[{x:5,y:8},{x:6,y:8}];c.walking=true;
  engine.world.time={day:3,hour:11,minute:42};engine.world.tick=123;engine.lastScheduleHour=11;engine.minuteProgress=1234;engine.logicProgress=2345;engine.movementProgress=3456;
  engine.save();const before={pos:{...c.pos},inside:c.inside,location:c.location,activity:c.activity,activityData:{...c.activityData},path:structuredClone(c.path),walking:c.walking};
  engine=make(file,()=>now);const restored=engine.world.characters[0];
  assert.deepEqual({pos:restored.pos,inside:restored.inside,location:restored.location,activity:restored.activity,activityData:restored.activityData,path:restored.path,walking:restored.walking},before);
  assert.deepEqual(engine.world.time,{day:3,hour:11,minute:42});assert.equal(engine.world.tick,123);assert.equal(engine.lastScheduleHour,11);assert.deepEqual([engine.minuteProgress,engine.logicProgress,engine.movementProgress],[1234,2345,3456]);
  engine.start();assert.deepEqual(restored.path,before.path);assert.deepEqual(restored.activityData,before.activityData);
 } finally {if(engine)engine.stop();fs.rmSync(dir,{recursive:true,force:true});}
});
test('initial local decisions work with AI disabled, configured or unavailable without issuing a request',()=>{
 const previous={url:process.env.LLM_BASE_URL,limit:process.env.LLM_DAILY_LIMIT,file:process.env.LLM_API_KEY_FILE},original=LLMClient.prototype.complete;let calls=0;
 LLMClient.prototype.complete=function(){calls++;throw new Error('provider unavailable');};delete process.env.LLM_API_KEY_FILE;
 try {
  for(const [url,limit] of [['','0'],['http://127.0.0.1:1/v1','10'],['http://127.0.0.1:1/v1','0']]){
   process.env.LLM_BASE_URL=url;process.env.LLM_DAILY_LIMIT=limit;const {dir,file}=fixture();
   try {const engine=make(file);assert.ok(engine.world.characters.every(c=>['eat','relax','think'].includes(c.activity)));assert.equal(engine.world.tick,0);}
   finally {fs.rmSync(dir,{recursive:true,force:true});}
  }
  assert.equal(calls,0);
 } finally {LLMClient.prototype.complete=original;for(const [key,value] of Object.entries({LLM_BASE_URL:previous.url,LLM_DAILY_LIMIT:previous.limit,LLM_API_KEY_FILE:previous.file})){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
