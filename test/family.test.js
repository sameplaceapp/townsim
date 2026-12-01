const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),express=require('express');
const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');
const {FamilyGraph}=require('../server/simulation/family');const {populateFamily}=require('./fixtures/family-fixture');const config=require('../config/default.json');
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-family-')),file=path.join(dir,'world.json');const engine=populateFamily(new SimulationEngine(config,null,()=>0,new StateManager(file)));return{dir,file,engine};}
const get=(family,id,type)=>family.connections(id).relationships.filter(r=>r.type===type);
const has=(family,id,type,other)=>get(family,id,type).some(r=>r.id===other);
test('three generations resolve reciprocal biological and marriage-based relationships across restarts',()=>{
 const f=fixture();let {engine}=f;
 try{
  const family=engine.family;
  assert.ok(has(family,'carol','parent','alice'));assert.ok(has(family,'alice','child','carol'));
  assert.ok(has(family,'carol','full_sibling','dave'));assert.ok(has(family,'dave','full_sibling','carol'));
  assert.ok(has(family,'carol','half_sibling','emma'));assert.ok(has(family,'emma','half_sibling','carol'));
  assert.ok(has(family,'grace','grandparent','alice'));assert.ok(has(family,'alice','grandchild','grace'));
  assert.ok(has(family,'grace','aunt_uncle','dave'));assert.ok(has(family,'dave','niece_nephew','grace'));
  assert.ok(has(family,'grace','first_cousin','ivy'));assert.ok(has(family,'ivy','first_cousin','grace'));
  assert.ok(has(family,'carol','spouse','leo'));assert.ok(has(family,'leo','spouse','carol'));
  assert.ok(has(family,'carol','former_spouse','henry'));assert.ok(has(family,'henry','former_spouse','carol'));
  assert.ok(has(family,'grace','step_parent','leo'));assert.ok(has(family,'leo','step_child','grace'));
  assert.ok(has(family,'grace','step_sibling','mia'));assert.ok(has(family,'mia','step_sibling','grace'));
  assert.ok(has(family,'carol','step_child','theo'));assert.ok(has(family,'theo','step_parent','carol'));
  assert.ok(!has(family,'carol','step_child','nora'));assert.ok(!has(family,'nora','step_parent','carol'));
  assert.equal(get(family,'grace','grandparent').find(r=>r.id==='alice').status,'deceased');
  assert.equal(get(family,'carol','former_spouse').find(r=>r.id==='henry').marriageStatus,'divorced');
  assert.equal(get(family,'theo','step_parent').find(r=>r.id==='carol').marriageStatus,'divorced');
  const before=structuredClone(family.connections('grace'));const history=structuredClone(engine.history.toJSON());engine.save();
  assert.equal(JSON.parse(fs.readFileSync(f.file,'utf8')).family,undefined);
  engine=new SimulationEngine(config,null,()=>0,new StateManager(f.file));assert.deepEqual(engine.family.connections('grace'),before);assert.deepEqual(engine.history.toJSON(),history);
  const leo=engine.world.characters.find(c=>c.id==='leo');engine.mortality.die(leo,50);engine.save();
  engine=new SimulationEngine(config,null,()=>0,new StateManager(f.file));assert.ok(has(engine.family,'carol','former_spouse','leo'));
  assert.equal(get(engine.family,'grace','step_parent').find(r=>r.id==='leo').marriageStatus,'widowed');
  assert.ok(has(engine.family,'grace','grandparent','alice'));assert.ok(has(engine.family,'grace','first_cousin','ivy'));
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test('close biological relatives cannot romance, marry or reproduce; ordinary family interactions remain available',()=>{
 const f=fixture(),{engine,dir}=f;
 try{
  const p=id=>engine.world.characters.find(c=>c.id===id),grace=p('grace'),ivy=p('ivy'),mia=p('mia');
  assert.equal(engine.partnerships.eligible(grace,ivy),false);assert.equal(engine.partnerships.eligible(grace,mia),true);
  assert.equal(engine.reproduction.reason({id:'x',partners:['grace','ivy'],startedDay:1}),'close biological relatives');
  assert.equal(grace.relationships[ivy.id],undefined);engine.family.connections(grace.id);assert.equal(grace.relationships[ivy.id],undefined);
  engine.interactions.updateRelationship(grace,ivy,'flirt');assert.equal(grace.relationships[ivy.id],undefined);
  engine.interactions.updateRelationship(grace,ivy,'chat');assert.ok(grace.relationships[ivy.id]);
  grace.pos={x:1,y:1};ivy.pos={x:1,y:1};grace.inside=false;ivy.inside=false;ivy.activity='idle';
  engine.world.time={day:5,hour:12,minute:0};engine.lastScheduleHour=12;
  engine.scheduler.evaluate=()=>[{character:grace,reason:'encounter'}];engine.llmBatcher.decide=()=>[{character:grace,action:{type:'flirt',target:ivy.id},say:'A romantic remark'}];
  engine.tick();assert.equal(grace.activity,'chat');assert.notEqual(grace.say,'A romantic remark');
  const scores=()=>({affection:8,trust:8,attraction:6,respect:7,level:7,tag:'friend',interactionCount:12});grace.relationships[ivy.id]=scores();ivy.relationships[grace.id]=scores();
  const partnership={id:'invalid-fixture-pair',partners:[grace.id,ivy.id],startedDay:1};engine.partnerships.active.set(partnership.id,partnership);engine.partnerships.byCharacter.set(grace.id,partnership);engine.partnerships.byCharacter.set(ivy.id,partnership);
  for(const day of [20,21,22]){engine.world.time={day,hour:12,minute:0};engine.marriages.onInteraction(day%2?grace:ivy,day%2?ivy:grace,'comfort');}
  assert.equal(engine.marriages.current.has(grace.id),false);
  assert.equal(engine.dramaEngine.createStoryline('love_triangle',{participants:['grace','ivy','mia'],roles:{}},engine.world.tick),null);
  grace.relationships[mia.id]={...scores(),tag:'parent'};mia.relationships[grace.id]={...scores(),tag:'child'};
  engine.interactions.updateRelationship(grace,mia,'chat');assert.equal(grace.relationships[mia.id].tag,'parent');assert.equal(mia.relationships[grace.id].tag,'child');assert.equal(engine.family.prohibited(grace,mia),true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('ancestry loops, self-parenting and duplicate IDs are rejected before overwriting the save',()=>{
 const f=fixture(),{engine,file,dir}=f;
 try{
  engine.save();const before=fs.readFileSync(file,'utf8'),bob=engine.world.characters.find(c=>c.id==='bob');bob.parentIds=['carol'];
  assert.throws(()=>engine.save(),/cycle/);assert.equal(fs.readFileSync(file,'utf8'),before);
  bob.parentIds=['bob'];assert.throws(()=>engine.save(),/parentage/);assert.equal(fs.readFileSync(file,'utf8'),before);
  bob.parentIds=[];engine.world.characters.push(bob);assert.throws(()=>engine.save(),/duplicate family identity/);assert.equal(fs.readFileSync(file,'utf8'),before);
  const restored=new SimulationEngine(config,null,()=>0,new StateManager(file));assert.ok(has(restored.family,'carol','parent','bob'));
  const corrupted=new StateManager(file).load();corrupted.characters.find(c=>c.id==='bob').parentIds=['bob'];new StateManager(file).saveRaw(corrupted);
  const corruptBytes=fs.readFileSync(file,'utf8');assert.throws(()=>new SimulationEngine(config,null,()=>0,new StateManager(file)),/parentage/);assert.equal(fs.readFileSync(file,'utf8'),corruptBytes);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('family API returns derived records and compatibility for active and deceased people',async()=>{
 const f=fixture(),{engine,dir}=f;let server;
 try{
  const app=express();app.set('engine',engine);app.use('/api',require('../server/api/routes'));server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});
  const url=`http://127.0.0.1:${server.address().port}/api/family`;
  const data=await(await fetch(`${url}/grace`)).json();assert.ok(data.relationships.some(r=>r.id==='alice'&&r.status==='deceased'&&r.type==='grandparent'));
  assert.equal((await(await fetch(`${url}/grace/compatibility/ivy`)).json()).romanceProhibited,true);
  assert.equal((await(await fetch(`${url}/grace/compatibility/mia`)).json()).romanceProhibited,false);
  assert.equal((await fetch(`${url}/missing`)).status,404);assert.equal((await fetch(`${url}/grace/compatibility/missing`)).status,404);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true});}
});
test('family graph handles a large multigenerational population without quadratic lookups',()=>{
 const people=[{id:'root',name:'Root',parentIds:[]}];
 for(let i=0;i<2500;i++){people.push({id:`p${i}`,name:`P${i}`,parentIds:['root']});people.push({id:`c${i}`,name:`C${i}`,parentIds:[`p${i}`]});}
 const start=performance.now(),family=new FamilyGraph({characters:people,deceased:[]},{records:[]},{daysPerYear:12});
 const result=family.connections('root');assert.equal(result.relationships.filter(r=>r.type==='child').length,2500);assert.equal(result.relationships.filter(r=>r.type==='grandchild').length,2500);
 assert.ok(performance.now()-start<5000,'family query exceeded a generous five-second budget');
});
