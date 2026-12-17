const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),express=require('express');
const {SimulationEngine}=require('../server/simulation/engine'),{StateManager}=require('../server/persistence/stateManager');
const {COMMUNITY}=require('../server/property/ownership');const config=require('../config/default.json');
function fixture(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-property-')),file=path.join(dir,'state.json');return {dir,file,load:()=>new SimulationEngine(config,null,()=>0,new StateManager(file))};}

test('legacy owners migrate deterministically without changing occupants, jobs or routines',()=>{
 const f=fixture();try{
  let e=f.load();const a=e.world.characters.find(c=>c.id==='alice'),home=e.households.info(a.id);
  assert.deepEqual(e.propertyOwnership.info('alice_house').owner,{type:'individual',id:'alice'});
  assert.equal(e.propertyOwnership.info('alice_house').acquiredAt,null);
  assert.equal(e.propertyOwnership.info('school').owner.type,'community');
  assert.equal(e.propertyOwnership.info('bakery').owner,null);
  assert.equal(e.world.characters.filter(c=>e.propertyOwnership.ownedBy(c.id).length).length,12);
  const routine=JSON.stringify(a.schedule);e.save();e=f.load();
  assert.equal(e.households.info(a.id).id,home.id);assert.equal(e.households.info(a.id).residenceId,home.residenceId);
  assert.equal(JSON.stringify(e.world.characters.find(c=>c.id===a.id).schedule),routine);
  assert.deepEqual(e.propertyOwnership.info('alice_house').owner,{type:'individual',id:'alice'});
  assert.equal(e.history.query({type:'property_transferred'}).events.length,0);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true})}
});

test('ownership transfers save atomically, preserve occupants and history, and reject duplicate transaction IDs',()=>{
 const f=fixture();try{
  let e=f.load();const before=e.households.info('alice');
  assert.equal(e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'example-1'),true);
  assert.deepEqual(e.households.info('alice'),before);assert.equal(e.world.characters.find(c=>c.id==='alice').home,'alice_house');
  assert.equal(e.propertyOwnership.info('alice_house').owner.id,'bob');assert.equal(e.propertyOwnership.ownedBy('bob').length,2);
  assert.equal(e.history.query({type:'property_transferred'}).events.length,1);
  e=f.load();assert.equal(e.propertyOwnership.info('alice_house').owner.id,'bob');assert.deepEqual(e.households.info('alice'),before);
  assert.equal(e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'example-1'),false);
  assert.throws(()=>e.propertyOwnership.transfer('bob_house',{type:'individual',id:'alice'},'example-1'),/already used/);
  assert.equal(e.propertyOwnership.transfer('alice_house',{type:'community',id:COMMUNITY},'example-2'),true);
  e=f.load();const info=e.propertyOwnership.info('alice_house');assert.equal(info.owner.type,'community');assert.equal(info.history.length,2);
  assert.deepEqual(info.history[0].from,{type:'individual',id:'alice'});assert.equal(info.history[1].from.id,'bob');
  assert.equal(e.history.query({type:'property_transferred'}).events.length,2);
  e.save();const backup=JSON.parse(fs.readFileSync(f.file+'.bak','utf8'));assert.equal(backup.buildings.alice_house.ownership.owner.type,'community');
  const copy=path.join(f.dir,'backup-copy.json');fs.copyFileSync(f.file+'.bak',copy);
  assert.equal(new SimulationEngine(config,null,()=>0,new StateManager(copy)).propertyOwnership.info('alice_house').owner.type,'community');
 }finally{fs.rmSync(f.dir,{recursive:true,force:true})}
});

test('unresolved legacy owner references are retained and corrupt transfer history is rejected',()=>{
 const f=fixture();try{
  let e=f.load();e.save();const store=new StateManager(f.file),old=store.load();
  delete old.buildings.alice_house.ownership;old.buildings.alice_house.owner='unknown-founder';store.saveRaw(old);
  e=f.load();assert.equal(e.propertyOwnership.info('alice_house').owner.id,'unknown-founder');
  assert.equal(e.propertyOwnership.info('alice_house').displayOwner.known,false);
  e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'verify-history');
  const corrupt=store.load();corrupt.buildings.alice_house.ownership.history[0].to.id='alice';store.saveRaw(corrupt);
  const before=fs.readFileSync(f.file,'utf8');assert.throws(()=>f.load(),/Inconsistent property history/);
  assert.equal(fs.readFileSync(f.file,'utf8'),before);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true})}
});

test('invalid owners, conflicts and snapshot failures do not change ownership or history',()=>{
 const f=fixture();try{
  const e=f.load(),before=structuredClone(e.propertyOwnership.info('alice_house'));
  assert.throws(()=>e.propertyOwnership.transfer('missing',{type:'individual',id:'bob'}),/Unknown building/);
  assert.throws(()=>e.propertyOwnership.transfer('alice_house',{type:'individual',id:'missing'}),/living resident/);
  assert.throws(()=>e.propertyOwnership.transfer('alice_house',{type:'household',id:'x'}),/Invalid owner/);
  const original=e.stateManager.saveRaw;e.stateManager.saveRaw=()=>{throw Error('disk failed')};
  assert.throws(()=>e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'failure'),/disk failed/);
  e.stateManager.saveRaw=original;
  assert.deepEqual(e.propertyOwnership.info('alice_house'),before);assert.equal(e.history.query({type:'property_transferred'}).events.length,0);
  assert.equal(e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'failure'),true);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true})}
});

test('when there is no heir, the community inherits and the deceased owner remains identifiable',()=>{
 const f=fixture();try{
  let e=f.load();const alice=e.world.characters.find(c=>c.id==='alice');e.mortality.die(alice,80);
  assert.deepEqual(e.propertyOwnership.info('alice_house').owner,{type:'community',id:COMMUNITY});
  e.save();e=f.load();
  const [change]=e.propertyOwnership.info('alice_house').history;
  assert.equal(e.propertyOwnership.describe(change.from).name,'Alice');
  assert.equal(e.propertyOwnership.describe(change.from).deceased,true);
  assert.equal(change.inheritance.relationship,'community');
  assert.equal(change.inheritance.deathEventId,e.world.deceased[0].deathEventId);
  assert.throws(()=>e.propertyOwnership.transfer('bob_house',{type:'individual',id:'alice'}),/living resident/);
 }finally{fs.rmSync(f.dir,{recursive:true,force:true})}
});

test('building ownership is available through a read-only API',async()=>{
 const f=fixture();let server;try{
  const e=f.load(),app=express();app.set('engine',e);app.use('/api',require('../server/api/routes'));
  server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s))});
  const url=`http://127.0.0.1:${server.address().port}/api/building`;
  const data=await(await fetch(`${url}/alice_house/ownership`)).json();assert.equal(data.displayOwner.name,'Alice');
  assert.equal((await fetch(`${url}/missing/ownership`)).status,404);
  assert.equal((await fetch(`${url}/alice_house/ownership`,{method:'POST'})).status,404);
  e.mortality.die(e.world.characters.find(c=>c.id==='alice'),80);
  const remembered=await(await fetch(`http://127.0.0.1:${server.address().port}/api/character/alice`)).json();
  assert.deepEqual(remembered.ownedProperties,[]);assert.equal(remembered.residenceOwner.type,'community');
  const updated=await(await fetch(`${url}/alice_house/ownership`)).json();
  assert.equal(updated.displayOwner.name,'Community');
  assert.equal(updated.history[0].inheritance.description,"Community inherited Alice's House from Alice");
  assert.ok(remembered.milestones.some(e=>e.id===updated.history[0].eventId));
  e.propertyOwnership.transfer('alice_house',{type:'individual',id:'bob'},'latest');
  const recent=await(await fetch(`${url}/alice_house/ownership?limit=1`)).json();
  assert.equal(recent.history.length,1);
  assert.equal(recent.history[0].to.id,'bob');
  assert.equal((await fetch(`${url}/alice_house/ownership?limit=0`)).status,400);
  assert.equal(e.propertyOwnership.info('alice_house').history.length,2);
 }finally{if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(f.dir,{recursive:true,force:true})}
});
