const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { SimulationEngine } = require('../server/simulation/engine');
const { StateManager } = require('../server/persistence/stateManager');
const base = require('../config/default.json');

process.env.LLM_DAILY_LIMIT = '0';
delete process.env.LLM_API_KEY_FILE;
function fixture(t, capacity = 4) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'willow-housing-test-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'world.json');
  const store = new StateManager(file);
  const load = (home = capacity) => new SimulationEngine(
    {...base, housing:{capacityByType:{home}}}, null, () => 0, new StateManager(file)
  );
  return {load, store, file, engine:load()};
}
const resident = (engine,id) => engine.world.characters.find(c => c.id === id);
const day = (engine,day) => {
  engine.world.time = {day,hour:0,minute:0};
  engine.calendar.dayStarted(day);
};
const milestones = engine => engine.history.query({type:'community_event'}).events
  .map(e => e.metadata.milestone).filter(name => name?.startsWith('housing_'));
function unhouse(e,id) {
  e.households.byMember.get(id).residenceId = null;
  resident(e,id).home = null;
}
function addMember(e,id,member) {
  const target = e.households.byMember.get(id);
  const old = e.households.byMember.get(member);
  old.status = 'merged';
  old.mergedInto = target.id;
  old.endedAt = {...e.world.time};
  target.members.push(member);
  e.households.byMember.set(member,target);
  resident(e,member).home = target.residenceId;
}

test('residential capacity uses only homes, persists and migrates the old four-place default', t => {
  const {engine:e, store, load, file} = fixture(t, 3);
  assert.equal(e.households.capacity('bakery'), 0);
  assert.equal(e.households.capacity('missing'), 0);
  assert.equal(e.households.housingDemand().totalCapacity, 36);
  e.world.buildings.alice_house.capacity = 2;
  e.save();
  const restored = load(8);
  const h = restored.households.housingDemand();
  assert.equal(h.totalCapacity, 35);
  assert.equal(h.occupiedCapacity, 12);
  assert.equal(h.vacantResidences, 0);
  assert.equal(h.additionalUnits, 0);
  assert.equal(h.surplusUnits, 0);
  const saved = store.load();
  delete saved.buildings.bob_house.capacity;
  delete saved.households.shortageActive;
  store.saveRaw(saved);
  const legacy = load(8);
  assert.equal(legacy.households.capacity('bob_house'), 4);
  assert.equal(legacy.households.capacity('alice_house'), 2);
  legacy.save();
  assert.equal(store.load().buildings.bob_house.capacity, 4);
  saved.buildings.bob_house.capacity = -1;
  store.saveRaw(saved);
  const before = fs.readFileSync(file);
  assert.throws(load, /Invalid residential capacity/);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('the planner reserves each vacancy once and uses the smallest suitable residence for a whole family', t => {
  const {engine:e, load} = fixture(t);
  addMember(e,'alice','bob');
  unhouse(e,'alice');
  resident(e,'bob').home = null;
  unhouse(e,'carol');
  const family = e.households.info('alice');
  const homes = e.world.buildings;
  homes.alice_house.capacity = 1;
  homes.bob_house.capacity = 2;
  homes.carol_house.capacity = 0;
  const h = e.households.housingDemand();
  assert.equal(h.unhousedHouseholds, 2);
  assert.equal(h.unhousedResidents, 3);
  assert.equal(h.vacantResidences, 2);
  assert.equal(h.plannedMoves, 2);
  assert.equal(h.priority, 'reuse');
  assert.equal(h.needsHousing, false);
  assert.equal(h.surplusUnits, 0);
  assert.deepEqual(e.households.housingDemand(), h);
  assert.deepEqual(e.households.info('alice'), family);
  day(e,6);
  assert.equal(e.households.info('alice').residenceId,null);
  day(e,7);
  assert.equal(e.households.info('alice').id, family.id);
  assert.equal(e.households.info('bob').id, family.id);
  assert.equal(resident(e,'alice').home, 'bob_house');
  assert.equal(resident(e,'bob').home, 'bob_house');
  assert.equal(resident(e,'carol').home, 'alice_house');
  assert.equal(e.households.housingDemand().unhousedHouseholds, 0);
  assert.deepEqual(milestones(e), []);
  e.save();
  const restored = load();
  day(restored,14);
  assert.deepEqual(restored.households.info('alice'), e.households.info('alice'));
  assert.equal(restored.history.query({type:'household_relocated'}).events.length, 2);
});

test('spare places in occupied homes cannot hide a shortage or be allocated to another household', t => {
  const {engine:e, load} = fixture(t);
  unhouse(e,'alice');
  unhouse(e,'bob');
  e.world.buildings.bob_house.capacity = 0;
  const start = e.households.housingDemand();
  assert.equal(start.totalCapacity, 44);
  assert.equal(start.vacantResidences, 1);
  assert.equal(start.plannedMoves, 1);
  assert.deepEqual(start.capacityTargets, [1]);
  for (let d=2;d<=8;d++) day(e,d);
  assert.equal(e.households.occupancy('alice_house'), 1);
  assert.equal(e.households.housingDemand().unhousedHouseholds, 1);
  e.save();
  const restored = load();
  for (let d=9;d<=13;d++) day(restored,d);
  assert.equal(restored.households.housingDemand().additionalUnits, 1);
  assert.deepEqual(milestones(restored), ['housing_shortage']);
  restored.mortality.die(resident(restored,'leo'), 80);
  assert.equal(restored.households.housingDemand().needsHousing, false);
  day(restored,14);
  day(restored,15);
  assert.equal(restored.households.occupancy('leo_house'), 1);
  assert.deepEqual(milestones(restored), ['housing_shortage','housing_recovery']);
  assert.equal(restored.stats.llmCalls, 0);
});

test('a crowded family relocates together, freeing its smaller home for another household', t => {
  const {engine:e, load} = fixture(t);
  addMember(e,'alice','bob');
  e.reproduction.deliver({id:'pregnancy:11111111-1111-4111-8111-111111111111',parents:['alice','bob'],gestationalParent:'alice'});
  const baby = e.world.characters.at(-1);
  const alice = resident(e,'alice');
  const before = structuredClone({schedule:alice.schedule,job:alice.job,activity:alice.activity,path:alice.path});
  const household = e.households.info('alice');
  const buildings = e.world.buildings;
  buildings.alice_house.capacity = 2;
  buildings.bob_house.capacity = 1;
  const small = e.households.housingDemand();
  assert.equal(small.overcrowdedHouseholds, 1);
  assert.equal(small.excessResidents, 1);
  assert.equal(small.occupiedCapacity, 12);
  assert.deepEqual(small.capacityTargets, [3]);
  assert.equal(small.priority, 'build');
  assert.equal(small.vacantResidences, 1);
  unhouse(e,'carol');
  buildings.bob_house.capacity = 0;
  assert.equal(e.households.housingDemand().additionalUnits, 0);
  assert.equal(e.households.housingDemand().plannedMoves, 2);
  e.save();
  const restored = load();
  day(restored,7);
  const moved = restored.households.info('alice');
  assert.equal(moved.id, household.id);
  assert.deepEqual(moved.members, household.members);
  assert.equal(moved.residenceId, 'carol_house');
  for (const id of moved.members) assert.equal(resident(restored,id).home, 'carol_house');
  const infant = resident(restored,baby.id);
  assert.equal(infant.location, 'carol_house');
  assert.deepEqual([infant.pos.x,infant.pos.y], buildings.carol_house.door);
  const a = resident(restored,'alice');
  assert.deepEqual({schedule:a.schedule,job:a.job,activity:a.activity,path:a.path}, before);
  assert.equal(resident(restored,'carol').home, 'alice_house');
  assert.equal(restored.propertyOwnership.info('carol_house').owner.id, 'carol');
  assert.equal(restored.households.housingDemand().overcrowdedHouseholds, 0);
  restored.save();
  const again = load();
  assert.deepEqual(again.households.info('alice'), moved);
  assert.equal(again.households.housingDemand().unhousedHouseholds, 0);
});

test('multiple existing households at one home share its capacity without requesting duplicate moves', t => {
  const {engine:e} = fixture(t);
  e.households.byMember.get('bob').residenceId = resident(e,'bob').home = 'alice_house';
  e.world.buildings.alice_house.capacity = 1;
  const h = e.households.housingDemand();
  assert.equal(h.excessResidents, 1);
  assert.equal(h.overcrowdedHouseholds, 2);
  assert.equal(h.plannedMoves, 1);
  assert.equal(h.needsHousing, false);
  day(e,7);
  assert.equal(e.households.occupancy('alice_house'), 1);
  assert.equal(e.households.occupancy('bob_house'), 1);
  assert.equal(e.history.query({type:'household_relocated'}).events.length, 1);
});

test('a replacement home frees a smaller unit in the estimate without promising it to a resident prematurely', t => {
  const {engine:e} = fixture(t);
  addMember(e,'alice','bob');
  unhouse(e,'carol');
  e.world.buildings.alice_house.capacity = 1;
  e.world.buildings.bob_house.capacity = 0;
  e.world.buildings.carol_house.capacity = 0;
  day(e,7);
  const h = e.households.housingDemand();
  assert.deepEqual(h.capacityTargets, [2]);
  assert.equal(h.plannedMoves, 0);
  assert.equal(h.unhousedHouseholds, 1);
  assert.equal(e.households.info('carol').residenceId, null);
  assert.equal(e.households.occupancy('alice_house'), 2);
});

test('a pending separation is counted once and a departing resident cannot move back into the same crowded home', t => {
  const {engine:e} = fixture(t);
  addMember(e,'alice','bob');
  addMember(e,'alice','carol');
  e.households.byMember.get('alice').cohabitation = {
    partnershipId:'ended', moverId:'bob', previousResidenceId:'bob_house'
  };
  e.world.buildings.alice_house.capacity = 1;
  e.world.buildings.bob_house.capacity = 2;
  e.world.buildings.carol_house.capacity = 0;
  assert.deepEqual(e.households.housingDemand().capacityTargets, [2]);
  day(e,7);
  assert.equal(resident(e,'bob').home, 'bob_house');
  assert.equal(e.households.occupancy('alice_house'), 2);
  assert.equal(e.households.housingDemand().additionalUnits, 1);
  assert.equal(e.history.query({type:'household_relocated'}).events.length, 1);
});

test('an adult child at home is counted separately, without an automatic move or new demand', t => {
  const {engine:e} = fixture(t);
  addMember(e,'alice','bob');
  const child = resident(e,'bob');
  child.parentIds = ['alice'];
  child.birthDate = {year:-17,dayOfYear:2};
  child.lifecycle = 'teen';
  const before = e.households.housingDemand();
  assert.equal(before.eligibleIndependentAdults, 0);
  assert.equal(before.surplusUnits, 1);
  day(e,2);
  day(e,12);
  const h = e.households.housingDemand();
  assert.equal(h.eligibleIndependentAdults, 1);
  assert.equal(h.additionalUnits, 0);
  assert.equal(h.surplusUnits, 1);
  assert.equal(child.home, 'alice_house');
  assert.equal(e.history.query({type:'household_relocated'}).events.length, 0);
});

test('a smaller vacancy can relieve actual crowding after an adult child has had a year at home', t => {
  const {engine:e,load} = fixture(t);
  addMember(e,'alice','bob');
  const child = resident(e,'bob');
  child.parentIds = ['alice'];
  child.birthDate = {year:-17,dayOfYear:2};
  child.lifecycle = 'teen';
  e.world.buildings.alice_house.capacity = 1;
  e.world.buildings.bob_house.capacity = 1;
  day(e,2);
  day(e,13);
  assert.equal(child.home,'alice_house');
  assert.deepEqual(e.households.housingDemand().capacityTargets,[2]);
  const schedule = structuredClone(child.schedule);
  day(e,14);
  assert.equal(child.home,'bob_house');
  assert.deepEqual(child.schedule,schedule);
  assert.equal(e.households.housingDemand().needsHousing,false);
  assert.deepEqual(milestones(e),['housing_shortage','housing_recovery']);
  e.save();
  const restored = load();
  day(restored,21);
  assert.deepEqual(restored.households.info('bob'),e.households.info('bob'));
  assert.deepEqual(resident(restored,'bob').parentIds,['alice']);
  assert.deepEqual(restored.households.info('alice').members,['alice']);
  const history = restored.history.query({type:'household_relocated'}).events;
  assert.equal(history.length,1);
  assert.equal(history[0].metadata.reason,'independence');
});

test('a parent caring for a dependent is not separated to fill an undersized vacancy', t => {
  const {engine:e} = fixture(t);
  addMember(e,'alice','bob');
  addMember(e,'alice','carol');
  resident(e,'bob').parentIds = ['alice'];
  const child = resident(e,'carol');
  child.parentIds = ['bob'];
  child.lifecycle = 'child';
  child.birthDate = {year:-5,dayOfYear:1};
  for (const id of ['alice_house','bob_house','carol_house']) e.world.buildings[id].capacity = 2;
  day(e,7);
  const h = e.households.housingDemand();
  assert.equal(h.eligibleIndependentAdults,0);
  assert.deepEqual(h.capacityTargets,[3]);
  assert.deepEqual(e.households.info('alice').members,['alice','bob','carol']);
});

test('a blocked birth, vacancy, recovery and restart work through the headless calendar demo', () => {
  const out = execFileSync(process.execPath,[require.resolve('../scripts/housing-demo')],{encoding:'utf8'});
  assert.match(out,/PASS/);
});
