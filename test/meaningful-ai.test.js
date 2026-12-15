const test=require('node:test'),assert=require('node:assert/strict');
const {LLMBatcher}=require('../server/llm/batcher');
const {DramaEngine}=require('../server/simulation/dramaEngine');
const config=require('../config/default.json');

function person(id){return {id,name:id,job:'baker',personality:['kind'],personalityAbbr:'knd',recentMemory:[],schedule:{},relationships:{},pos:{x:1,y:1},needs:{hunger:3,energy:3,social:8,fun:1},activity:'idle',home:id+'_house',getNeedsCompressed:()=> 'h3e3s8f1'};}
function setup(){
 const a=person('alice'),b=person('grace'),outside=person('jack');let near=[a,b];
 const world={config,time:{day:4,hour:12,minute:0},tick:500,phase:'afternoon',characters:[a,b,outside],getCharactersNear:()=>near};
 const drama=new DramaEngine(world);const story={id:'s1',type:'rivalry',phase:'tension_building',participants:[a.id,b.id],roles:{},events:[{type:'storyline_started'},{type:'argue',actor:a.id,target:b.id}],startTick:400,lastEventTick:499,tension:.5};
 drama.activeStorylines.push(story);
 const batch=new LLMBatcher(config,world,{llmCalls:0,llmTokensIn:0,llmTokensOut:0});batch.enabled=true;batch.budget.available=()=>true;batch.promptBuilder.dramaEngine=drama;
 return {a,b,outside,world,drama,story,batch,setNear:value=>{near=value}};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('routine encounters, movement, early stories and irrelevant or absent residents make zero AI requests',async()=>{
 const f=setup(),{a,b,outside,story,batch}=f;let requests=0;
 batch.client.complete=async()=>{requests++;return {content:'[A1]ACT:argue,grace',tokensIn:1,tokensOut:1}};
 const decision=c=>[{character:c,reason:'encounter'}];
 story.events=[{type:'storyline_started'}];batch.decide(decision(a));await flush();
 story.events.push({type:'argue',actor:a.id,target:b.id});story.phase='setup';batch.decide(decision(a));await flush();
 story.phase='tension_building';batch.decide(decision(outside));await flush();
 f.setNear([a]);batch.decide(decision(a));await flush();
 f.setNear([a,b]);f.drama.activeStorylines=[];
 for(let i=0;i<100;i++){a.activity=['wander','idle','greet','goto'][i%4];batch.decide(decision(a));await flush();}
 assert.equal(requests,0);assert.equal(batch.stats.llmCalls,0);
});

test('one grounded story scene requests AI once per phase with simulated-time spacing and persists that pacing',async()=>{
 const {a,b,world,drama,story,batch}=setup();let requests=0, prompts=[];
 batch.client.complete=async(system,user)=>{requests++;prompts.push({system,user});return {content:'[A1]ACT:apologize,grace|SAY:I am sorry.',tokensIn:4,tokensOut:2}};
 const decision=[{character:a,reason:'encounter'}];
 const local=batch.decide(decision);assert.ok(local[0].action);await flush();assert.equal(requests,1);
 assert.match(prompts[0].user,/story:rivalry\(tension_building\)/);assert.match(prompts[0].user,/recent:alice argue grace/);
 assert.doesNotMatch(prompts[0].user,/sched:|needs\(/);assert.doesNotMatch(prompts[0].system,/goto\(/);
 const cached=batch.decide(decision);assert.equal(cached[0].source,'llm');assert.equal(cached[0].action.type,'apologize');
 for(let i=0;i<10;i++){world.tick++;batch.decide(decision);await flush();}assert.equal(requests,1);
 story.phase='climax';world.time.hour=18;batch.decide(decision);await flush();assert.equal(requests,1);
 world.time={day:5,hour:0,minute:0};batch.decide(decision);await flush();assert.equal(requests,2);
 const snapshot=JSON.parse(JSON.stringify(drama.toJSON()));const restored=new DramaEngine(world);restored.fromJSON(snapshot);
 batch.promptBuilder.dramaEngine=restored;world.time={day:6,hour:0,minute:0};batch.decide(decision);await flush();assert.equal(requests,2);
 assert.deepEqual(restored.activeStorylines[0].aiRequestedPhases,['tension_building','climax']);
});

test('unrelated routine actions or people in model replies are never reused',async()=>{
 const f=setup(),{a,b,outside,world,drama,story,batch}=f;let reply='[A1]ACT:goto,park';
 batch.client.complete=async()=>({content:reply,tokensIn:1,tokensOut:1});
 batch.decide([{character:a,reason:'encounter'}]);await flush();assert.equal(batch.cache.get(a,world),null);
 story.phase='climax';world.time={day:5,hour:1,minute:0};f.setNear([a,b,outside]);reply='[A1]ACT:apologize,jack';
 batch.decide([{character:a,reason:'encounter'}]);await flush();
 const result=batch.decide([{character:a,reason:'encounter'}]);assert.notEqual(result[0].source,'llm');
 assert.ok(batch.decisionStats.discarded>=2);
});

test('AI-disabled and exhausted worlds continue locally without consuming storyline opportunities',async()=>{
 const {a,story,batch}=setup();let requests=0;
 batch.client.complete=async()=>{requests++;return null};
 batch.enabled=false;const first=batch.decide([{character:a,reason:'encounter'}]);await flush();
 assert.ok(first[0].action);assert.equal(requests,0);assert.equal(story.aiRequestedPhases,undefined);
 batch.enabled=true;batch.budget.available=()=>false;
 const second=batch.decide([{character:a,reason:'encounter'}]);await flush();
 assert.ok(second[0].action);assert.equal(requests,0);assert.equal(story.aiRequestedPhases,undefined);
});

test('an unattended accelerated town sends no requests for routine events', {timeout:60000}, async t=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-ai-unattended-'));
 const oldUrl=process.env.LLM_BASE_URL,oldFetch=global.fetch,oldRandom=Math.random;
 let seed=1,now=0,engine,requests=[];
 try{
  process.env.LLM_BASE_URL='https://example.invalid';
  Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  global.fetch=async(_url,options)=>{
   const request=JSON.parse(options.body);requests.push({minute:engine.dramaEngine.simulationMinute(),prompt:request.messages[1].content});
   return {ok:true,status:200,json:async()=>({choices:[{message:{content:'[A1]ACT:apologize,alice'}}],usage:{prompt_tokens:1,completion_tokens:1}})};
  };
  engine=new SimulationEngine(config,null,()=>now,new StateManager(path.join(dir,'world.json')));
  engine.stateManager.saveRaw=()=>{};engine.llmBatcher.budget.available=()=>true;engine.llmBatcher.client.budget={reserve:()=>true};
  engine.start();engine.setSpeed(5);
  for(let tick=0;tick<30*144;tick++){now+=config.simulation.tickInterval/5;engine.sync();await flush();}
  engine.stop();
  t.diagnostic(`${requests.length} AI requests over 30 accelerated simulation days`);
  assert.ok(engine.world.time.day>=30);
  for(const request of requests){assert.match(request.prompt,/\|story:/);assert.match(request.prompt,/\|recent:(?!none)/);assert.doesNotMatch(request.prompt,/sched:/);}
  for(let i=1;i<requests.length;i++)assert.ok(requests[i].minute-requests[i-1].minute>=12*60);
 }finally{
  engine?.stop();global.fetch=oldFetch;Math.random=oldRandom;
  if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;
  fs.rmSync(dir,{recursive:true,force:true});
 }
});

test('a real simulation tick can use an AI response for an established significant storyline',async()=>{
 const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
 const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-ai-story-'));
 const oldUrl=process.env.LLM_BASE_URL,oldFetch=global.fetch,oldRandom=Math.random;
 try{
  process.env.LLM_BASE_URL='https://example.invalid';Math.random=()=>0.9;
  const engine=new SimulationEngine(config,null,()=>0,new StateManager(path.join(dir,'world.json')));
  engine.stateManager.saveRaw=()=>{};const [a,b]=engine.world.characters;
  a.pos={x:10,y:10};b.pos={x:10,y:10};a.inside=false;b.inside=false;a.location=null;b.location=null;
  a.activity='relax';b.activity='relax';a.needs={hunger:3,energy:3,social:8,fun:1,hygiene:3};
  engine.world.time={day:3,hour:12,minute:0};engine.lastScheduleHour=12;
  engine.dramaEngine.activeStorylines.push({id:'controlled-story',type:'rivalry',phase:'tension_building',participants:[a.id,b.id],roles:{},events:[{type:'argue',actor:a.id,target:b.id}],startTick:0,lastEventTick:0,tension:.5});
  engine.scheduler.evaluate=()=>[{character:a,reason:'encounter'}];
  engine.llmBatcher.budget.available=()=>true;engine.llmBatcher.client.budget={reserve:()=>true};let requests=0;
  global.fetch=async()=>{requests++;return {ok:true,status:200,json:async()=>({choices:[{message:{content:`[A1]ACT:apologize,${b.id}`}}],usage:{}})}};
  engine.tick();await flush();engine.tick();
  assert.equal(requests,1);assert.equal(a.activity,'apologize');
  assert.equal(engine.getStats().aiBudget.diagnostics.decisions.applied,1);
 }finally{
  global.fetch=oldFetch;Math.random=oldRandom;if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;
  fs.rmSync(dir,{recursive:true,force:true});
 }
});
