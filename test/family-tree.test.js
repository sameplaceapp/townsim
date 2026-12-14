const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),express=require('express');
const {SimulationEngine}=require('../server/simulation/engine');const {StateManager}=require('../server/persistence/stateManager');
const {FamilyGraph}=require('../server/simulation/family');const {populateFamily}=require('./fixtures/family-fixture');const config=require('../config/default.json');
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-family-tree-')),file=path.join(dir,'world.json');const engine=populateFamily(new SimulationEngine(config,null,()=>0,new StateManager(file)));return {dir,file,engine};}
const find=(page,group,id)=>page.groups[group].items.find(p=>p.id===id);
test('tree pages preserve biological and marriage relations, deceased ages and history across restart',()=>{
 const f=fixture();let {engine}=f;
 try {
  const before=JSON.stringify(engine.world.characters.map(c=>({id:c.id,parents:c.parentIds}))),history=structuredClone(engine.history.toJSON());
  const grace=engine.family.treePage('grace');assert.equal(grace.subject.name,'Grace');assert.deepEqual(grace.subject.birthDate,{year:-24,dayOfYear:1});assert.deepEqual(Object.keys(grace.groups),['parents','siblings','spouses','children']);
  assert.equal(find(grace,'parents','carol').relation,'parent');assert.equal(find(grace,'siblings','jack').relation,'half_sibling');assert.equal(find(grace,'siblings','nora').relation,'half_sibling');
  const grandparents=engine.family.treePage('grace','grandparents');assert.equal(find(grandparents,'grandparents','alice').status,'deceased');assert.equal(find(grandparents,'grandparents','alice').age,80);
  assert.equal(find(grandparents,'grandparents','alice').diedAt.day,5);
  const carol=engine.family.treePage('carol');assert.equal(find(carol,'spouses','leo').relation,'spouse');assert.equal(find(carol,'spouses','henry').relation,'former_spouse');
  assert.equal(find(carol,'spouses','henry').marriageStatus,'divorced');assert.equal(find(carol,'children','grace').relation,'child');assert.equal(find(carol,'children','jack').relation,'child');
  const other=engine.family.treePage('carol','other');assert.equal(find(other,'other','mia').relation,'step_child');assert.equal(find(other,'other','theo').marriageStatus,'divorced');assert.equal(find(other,'other','nora'),undefined);
  assert.equal(JSON.stringify(engine.world.characters.map(c=>({id:c.id,parents:c.parentIds}))),before);assert.deepEqual(engine.history.toJSON(),history);
  engine.save();engine=new SimulationEngine(config,null,()=>0,new StateManager(f.file));assert.deepEqual(engine.family.treePage('carol'),carol);assert.deepEqual(engine.family.treePage('grace','grandparents'),grandparents);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true});}
});
test('tree group pages are bounded, complete, sorted and reject invalid requests',()=>{
 const people=[{id:'root',name:'Root',birthDate:{year:1,dayOfYear:1}}];for(let i=0;i<201;i++)people.push({id:`child:${String(i).padStart(3,'0')}`,name:`Child ${i}`,parentIds:['root'],birthDate:{year:1,dayOfYear:1}});
 const family=new FamilyGraph({characters:people,deceased:[]},{records:[]},{daysPerYear:12,current:()=>({year:1,dayOfYear:1,daysPerYear:12})});
 const initial=family.treePage('root');assert.equal(initial.groups.children.items.length,8);assert.equal(initial.groups.children.nextOffset,8);
 let offset=0,ids=[];do{const p=family.treePage('root','children',offset,7).groups.children;assert.ok(p.items.length<=7);ids.push(...p.items.map(c=>c.id));offset=p.nextOffset;}while(offset!==null);
 assert.equal(ids.length,201);assert.equal(new Set(ids).size,201);assert.deepEqual(ids,[...ids].sort());
 for(const args of [['bad',0,8],['children',-1,8],['children',0,21],['core',1,8]])assert.throws(()=>family.treePage('root',...args),/Invalid/);
 assert.equal(family.treePage('missing'),null);
});
test('tree API bounds group requests and the simulation remains active while browsing',async()=>{
 const f=fixture(),{engine,dir}=f;let server;
 try {
  let now=0;engine.now=()=>now;engine.start();const app=express();app.set('engine',engine);app.use('/api',require('../server/api/routes'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});const url=`http://127.0.0.1:${server.address().port}/api/family/grace/tree`;
  const result=await(await fetch(`${url}?group=grandparents&limit=1`)).json();assert.equal(result.groups.grandparents.items.length,1);assert.equal(result.groups.grandparents.nextOffset,1);
  for(const query of ['?group=nope','?limit=21','?limit=0','?offset=-1','?group=core&offset=1','?limit=x','?revision=bad'])assert.equal((await fetch(url+query)).status,400);
  assert.equal((await fetch(`${url.replace('/grace/','/missing/')}`)).status,404);
  now+=config.simulation.minuteInterval;engine.sync();assert.equal(engine.world.time.minute,1);assert.equal(engine.running,true);
  const carolUrl=url.replace('/grace/','/carol/');const carol=await(await fetch(carolUrl)).json();
  const marriage=engine.marriages.current.get('carol');marriage.status='separated';
  assert.equal((await fetch(`${carolUrl}?group=children&revision=${encodeURIComponent(carol.revision)}`)).status,409);marriage.status='married';
  engine.world.characters.pop();assert.equal((await fetch(`${url}?group=grandparents&revision=${encodeURIComponent(result.revision)}`)).status,409);
 }finally{engine.stop();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(dir,{recursive:true,force:true});}
});

test('branches containing only deceased residents remain navigable and do not invent unknown data',()=>{
 const deceased=[{id:'ancestor',name:'Ancestor',deceased:true,ageAtDeath:81},{id:'descendant',name:'Descendant',deceased:true,ageAtDeath:72,parentIds:['ancestor','missing:parent']}];
 const graph=new FamilyGraph({characters:[],deceased},{records:[]},{daysPerYear:12,current:()=>({year:1,dayOfYear:1,daysPerYear:12})});
 assert.equal(find(graph.treePage('ancestor'),'children','descendant').status,'deceased');
 const branch=graph.treePage('descendant');assert.equal(find(branch,'parents','ancestor').age,81);
 assert.deepEqual(find(branch,'parents','missing:parent'),{id:'missing:parent',name:null,status:'unknown',age:null,color:null,relation:'parent'});
});
