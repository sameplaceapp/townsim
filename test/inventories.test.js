const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Inventories,DEFAULT_OWNER}=require('../server/resources/inventories');
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const config=require('../config/default.json');
const world={buildings:{store:{id:'store'}}};

test('bounded inventories transfer atomically and reject invalid or duplicate transactions',()=>{
 const inv=new Inventories(world);inv.create('building:store',5);
 assert.equal(inv.add(DEFAULT_OWNER,'food',10,'harvest-1'),true);
 assert.equal(inv.add(DEFAULT_OWNER,'food',10,'harvest-1'),false);
 assert.equal(inv.available(DEFAULT_OWNER,'food',10),true);
 assert.equal(inv.transfer(DEFAULT_OWNER,'building:store','food',4,'move-1'),true);
 assert.equal(inv.transfer(DEFAULT_OWNER,'building:store','food',4,'move-1'),false);
 assert.equal(inv.transfer(DEFAULT_OWNER,'building:store','food',2,'move-2'),false);
 assert.equal(inv.remove(DEFAULT_OWNER,'food',7,'remove-1'),false);
 assert.equal(inv.total('food'),10);assert.equal(inv.get(DEFAULT_OWNER).quantities.food,6);
 assert.equal(inv.get('building:store').quantities.food,4);assert.equal(inv.hasCapacity('building:store',1),true);
 assert.equal(inv.add('building:store','wood',1),true);assert.equal(inv.hasCapacity('building:store',1),false);
 assert.equal(inv.remove(DEFAULT_OWNER,'food',3,'remove-1'),true);assert.equal(inv.total('food'),7);
 const copy=inv.get(DEFAULT_OWNER);copy.quantities.food=999;assert.equal(inv.get(DEFAULT_OWNER).quantities.food,3);
 for(const value of [0,-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,'1']) assert.throws(()=>inv.add(DEFAULT_OWNER,'food',value),/Invalid/);
 assert.throws(()=>inv.add(DEFAULT_OWNER,'gold',1),/Unknown/);
 assert.throws(()=>inv.transfer(DEFAULT_OWNER,DEFAULT_OWNER,'food',1),/different/);
 assert.throws(()=>inv.create('building:missing',10),/Unknown/);
 assert.throws(()=>inv.create('settlement:next',Infinity),/Invalid/);
});

test('simultaneously queued requests cannot overspend stock or overfill a destination',async()=>{
 const inv=new Inventories(world);inv.create('building:store',7);inv.add(DEFAULT_OWNER,'stone',10);
 const attempts=await Promise.all(Array.from({length:20},()=>Promise.resolve().then(()=>inv.transfer(DEFAULT_OWNER,'building:store','stone',1))));
 assert.equal(attempts.filter(Boolean).length,7);assert.equal(inv.total('stone'),10);
 assert.equal(inv.get(DEFAULT_OWNER).quantities.stone,3);assert.equal(inv.get('building:store').quantities.stone,7);
});

test('world save and backup restore inventories, transaction IDs and legacy worlds without altering residents',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-inventories-')),file=path.join(dir,'state.json');
 try {
  let engine=new SimulationEngine(config,null,()=>0,new StateManager(file));const ids=engine.world.characters.map(c=>c.id);
  engine.inventories.add(DEFAULT_OWNER,'wood',12,'wood-1');engine.save();engine.save();
  const backup=JSON.parse(fs.readFileSync(file+'.bak','utf8'));assert.equal(backup.inventories.inventories[0].quantities.wood,12);
  const isolatedBackup=path.join(dir,'restore.json');fs.copyFileSync(file+'.bak',isolatedBackup);
  const restoredBackup=new SimulationEngine(config,null,()=>0,new StateManager(isolatedBackup));
  assert.equal(restoredBackup.inventories.total('wood'),12);
  assert.equal(restoredBackup.inventories.add(DEFAULT_OWNER,'wood',12,'wood-1'),false);
  engine=new SimulationEngine(config,null,()=>0,new StateManager(file));
  assert.equal(engine.inventories.total('wood'),12);assert.equal(engine.inventories.add(DEFAULT_OWNER,'wood',12,'wood-1'),false);
  assert.deepEqual(engine.world.characters.map(c=>c.id),ids);
  const legacy=new StateManager(file).load();delete legacy.inventories;delete legacy.foodEconomy;new StateManager(file).saveRaw(legacy);
  engine=new SimulationEngine(config,null,()=>0,new StateManager(file));
  assert.deepEqual(engine.world.characters.map(c=>c.id),ids);assert.equal(engine.inventories.total('wood'),0);
  assert.ok(engine.inventories.get(DEFAULT_OWNER));
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('corrupt inventory data fails closed and does not overwrite a save',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'willow-inventories-invalid-')),file=path.join(dir,'state.json');
 try {
  const engine=new SimulationEngine(config,null,()=>0,new StateManager(file));engine.save();
  const state=new StateManager(file).load();state.inventories.inventories[0].quantities.food=-1;new StateManager(file).saveRaw(state);
  const before=fs.readFileSync(file,'utf8');assert.throws(()=>new SimulationEngine(config,null,()=>0,new StateManager(file)),/Invalid inventory/);
  assert.equal(fs.readFileSync(file,'utf8'),before);
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
