const test = require('node:test');
const assert = require('node:assert/strict');
const { LLMClient } = require('../server/llm/client');
const { LLMBatcher } = require('../server/llm/batcher');
const { ResponseParser } = require('../server/llm/responseParser');
const config = require('../config/default.json');

function character(id, name) {
  return { id, name, job:'baker', personality:[], personalityAbbr:'', recentMemory:[], schedule:{},
    relationships:{}, pos:{x:0,y:0}, needs:{hunger:1,energy:1,social:8,fun:1}, activity:'idle',
    home:'home', getNeedsCompressed:()=> 'h1e1s8f1' };
}

test('diagnostics distinguish provider failures, timeouts, malformed replies and successful responses without exposing secrets', async () => {
  const originalFetch = global.fetch, originalWarn = console.warn, originalKey = process.env.LLM_API_KEY;
  const oldFile = process.env.LLM_API_KEY_FILE;
  try {
    delete process.env.LLM_API_KEY_FILE;
    process.env.LLM_API_KEY = 'secret-example-value';
    console.warn = () => {};
    const client = new LLMClient({...config, llm:{...config.llm,maxRetries:1}}, {reserve:()=>true});
    global.fetch = async () => ({ok:false,status:429,text:async()=> 'secret-example-value'});
    assert.equal(await client.complete('private prompt','private context'),null);
    assert.equal(client.diagnostics.lastFailure.type,'http_error');
    assert.equal(client.diagnostics.lastFailure.status,429);
    global.fetch = async () => { const e=new Error('secret-example-value');e.name='AbortError';throw e; };
    assert.equal(await client.complete('private prompt','private context'),null);
    assert.equal(client.diagnostics.lastFailure.type,'timeout');
    global.fetch = async () => ({ok:true,status:200,json:async()=>{throw new Error('secret-example-value')}});
    assert.equal(await client.complete('private prompt','private context'),null);
    assert.equal(client.diagnostics.lastFailure.type,'invalid_response');
    global.fetch = async () => ({ok:true,status:200,json:async()=>({error:{message:'secret-example-value'}})});
    assert.equal(await client.complete('private prompt','private context'),null);
    assert.equal(client.diagnostics.lastFailure.type,'provider_error');
    global.fetch = async () => ({ok:true,status:200,json:async()=>({choices:[{message:{content:'[A1]ACT:sing'}}],usage:{prompt_tokens:11,completion_tokens:3}})});
    assert.equal((await client.complete('private prompt','private context')).tokensIn,11);
    assert.equal(client.diagnostics.attempts,5);
    assert.equal(client.diagnostics.failures,4);
    assert.equal(client.diagnostics.responses,1);
    assert.ok(client.diagnostics.lastResponseAt);
    const safe=JSON.stringify(client.diagnostics);
    assert.ok(!safe.includes('secret-example-value'));
    assert.ok(!safe.includes('private prompt'));
    assert.ok(!safe.includes('[A1]'));
  } finally {
    global.fetch=originalFetch;console.warn=originalWarn;
    if(originalKey===undefined)delete process.env.LLM_API_KEY;else process.env.LLM_API_KEY=originalKey;
    if(oldFile===undefined)delete process.env.LLM_API_KEY_FILE;else process.env.LLM_API_KEY_FILE=oldFile;
  }
});

test('a real response can be reused once after the fallback changes activity, with no extra request', async () => {
  const oldUrl=process.env.LLM_BASE_URL, oldFetch=global.fetch;
  try {
    process.env.LLM_BASE_URL='https://example.invalid';
    const a=character('alice','Alice'), b=character('bob','Bob');
    const world={tick:10,time:{hour:12},phase:'morning',buildings:{},getCharactersNear:()=>[a,b]};
    const stats={llmCalls:0,llmTokensIn:0,llmTokensOut:0};
    const batch=new LLMBatcher(config,world,stats);
    batch.budget.available=()=>true;batch.client.budget={reserve:()=>true};
    let release,requests=0;
    global.fetch=async()=>{requests++;await new Promise(resolve=>{release=resolve});return {ok:true,status:200,json:async()=>({choices:[{message:{content:'[A1]ACT:chat(bob)|SAY:Hello!'}}],usage:{prompt_tokens:20,completion_tokens:4}})}};
    const first=batch.decide([{character:a,reason:'encounter'}]);
    assert.ok(first[0].action);a.activity='greet';world.tick++;
    release();await new Promise(resolve=>setImmediate(resolve));
    const second=batch.decide([{character:a,reason:'encounter'}]);
    assert.equal(second[0].action.type,'chat');assert.equal(second[0].action.target,'bob');
    assert.equal(second[0].say,'Hello!');assert.equal(requests,1);
    assert.equal(stats.llmCalls,1);assert.equal(batch.status().diagnostics.decisions.reused,1);
    assert.equal(batch.cache.get(a,world),null);
    assert.equal(batch.status().diagnostics.decisions.lastResponse.outcome,'parsed');
  } finally {global.fetch=oldFetch;if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;}
});

test('unparseable or outdated responses fall back without being reported as decisions', async () => {
  const oldUrl=process.env.LLM_BASE_URL;
  try {
    process.env.LLM_BASE_URL='https://example.invalid';
    const a=character('alice','Alice'),world={tick:1,time:{hour:12},phase:'morning',getCharactersNear:()=>[a]};
    const batch=new LLMBatcher(config,world,{llmCalls:0,llmTokensIn:0,llmTokensOut:0});
    batch.client.complete=async()=>({content:'[A1]I have no valid action',tokensIn:1,tokensOut:0});
    await batch.processSingleBatch([{character:a,reason:'encounter'}]);
    assert.equal(batch.status().diagnostics.decisions.lastResponse.outcome,'unusable');
    assert.equal(batch.cache.get(a,world),null);
    batch.client.complete=async()=>{world.tick+=13;return {content:'[A1]ACT:sing',tokensIn:1,tokensOut:1}};
    await batch.processSingleBatch([{character:a,reason:'encounter'}]);
    assert.equal(batch.status().diagnostics.decisions.lastResponse.outcome,'stale');
    assert.equal(batch.cache.get(a,world),null);
  } finally {if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;}
});

test('a slow response can survive 5x simulation time only while its context and target remain valid', async () => {
  const oldUrl=process.env.LLM_BASE_URL;
  try {
    process.env.LLM_BASE_URL='https://example.invalid';
    const a=character('alice','Alice'),b=character('bob','Bob');
    let nearby=[a,b];
    const world={tick:1,time:{hour:12},phase:'morning',buildings:{},getCharactersNear:()=>nearby};
    const batch=new LLMBatcher(config,world,{llmCalls:0,llmTokensIn:0,llmTokensOut:0});
    batch.client.complete=async()=>{world.tick+=8;return {content:'[A1]ACT:chat,bob',tokensIn:1,tokensOut:1}};
    await batch.processSingleBatch([{character:a,reason:'encounter'}]);
    assert.equal(batch.cache.get(a,world).action.type,'chat');
    assert.equal(batch.canReuse(a,batch.cache.get(a,world)),true);
    b.activity='sleep';
    assert.equal(batch.canReuse(a,batch.cache.get(a,world)),false);
    b.activity='idle';b.inside=true;b.location='other_house';
    assert.equal(batch.canReuse(a,batch.cache.get(a,world)),false);
    b.inside=false;b.location=null;nearby=[a];
    assert.equal(batch.cache.get(a,world),null);
  } finally {if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;}
});

test('parser accepts the documented action formats and does not turn invalid replies into idle decisions',()=>{
  const parser=new ResponseParser();
  const results=parser.parse('[A1]ACT:chat,bob|SAY:Hello\n[A2]ACT:goto(park)\n[A3]ACT:stormOff\n[A4]SAY:No action\n[A5]ACT:unknown',5);
  assert.deepEqual(results.map(r=>r.action.type),['chat','goto','stormOff']);
  assert.equal(results[1].action.target,'park');
});

test('the normal simulation loop can use a background provider decision without blocking', async () => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {SimulationEngine}=require('../server/simulation/engine');
  const {StateManager}=require('../server/persistence/stateManager');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-ai-loop-'));
  const oldUrl=process.env.LLM_BASE_URL,oldFetch=global.fetch,oldRandom=Math.random;
  let state=7;
  try {
    process.env.LLM_BASE_URL='https://example.invalid';
    Math.random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296};
    let requests=0, assigned=0;
    global.fetch=async()=>{requests++;return {ok:true,status:200,json:async()=>({choices:[{message:{content:'[A1]ACT:sing'}}],usage:{prompt_tokens:10,completion_tokens:2}})}};
    const engine=new SimulationEngine(config,null,()=>0,new StateManager(path.join(dir,'world.json')));
    engine.stateManager.saveRaw=()=>{};
    engine.llmBatcher.budget.available=()=>true;
    engine.llmBatcher.client.budget={reserve:()=>true};
    const assign=engine.actionManager.assignAction.bind(engine.actionManager);
    engine.actionManager.assignAction=(person,action)=>{if(action.type==='sing')assigned++;return assign(person,action)};
    for(let tick=0;tick<400 && assigned===0;tick++){
      engine.world.advanceClock(10);engine.tick();engine.moveCharacters();
      await new Promise(resolve=>setImmediate(resolve));
    }
    assert.ok(requests>0,'no natural encounter requested a decision');
    assert.ok(engine.stats.llmCalls>0,'provider responses were not counted');
    assert.ok(engine.llmBatcher.status().diagnostics.decisions.reused>0,'no returned decision was reused');
    assert.ok(assigned>0,'the simulation did not assign the returned action');
    assert.ok(engine.getStats().aiBudget.diagnostics.decisions.applied>0,'the assigned action was not visible in server statistics');
  } finally {
    global.fetch=oldFetch;Math.random=oldRandom;
    if(oldUrl===undefined)delete process.env.LLM_BASE_URL;else process.env.LLM_BASE_URL=oldUrl;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test('AI suggestions rejected by existing safety rules are not counted as applied', () => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {SimulationEngine}=require('../server/simulation/engine');
  const {StateManager}=require('../server/persistence/stateManager');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-ai-safety-'));
  try {
    const engine=new SimulationEngine(config,null,()=>0,new StateManager(path.join(dir,'world.json')));
    engine.stateManager.saveRaw=()=>{};
    const [a,b]=engine.world.characters;b.lifecycle='child';
    engine.scheduler.evaluate=()=>[{character:a,reason:'encounter'}];
    engine.llmBatcher.decide=()=>[{character:a,source:'llm',action:{type:'flirt',target:b.id}}];
    engine.tick();
    assert.equal(engine.llmBatcher.status().diagnostics.decisions.applied,0);
    assert.equal(engine.llmBatcher.status().diagnostics.decisions.rejected,1);
    assert.notEqual(a.activity,'flirt');
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
