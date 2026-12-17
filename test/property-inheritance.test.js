const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { SimulationEngine } = require('../server/simulation/engine');
const { StateManager } = require('../server/persistence/stateManager');
const { populateFamily } = require('./fixtures/family-fixture');
const config = require('../config/default.json');

process.env.LLM_DAILY_LIMIT = '0';
delete process.env.LLM_API_KEY_FILE;
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'willow-estate-'));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const file = path.join(dir, 'world.json');
  const load = () => new SimulationEngine(config, null, () => 0, new StateManager(file));
  return {load, file, engine:load()};
}
const resident = (e, id) => e.world.characters.find(c => c.id === id);
const events = e => e.history.query({type:'property_transferred'}).events.filter(event => event.metadata.milestone === 'inheritance');

test('three generations, multiple buildings and consecutive birthday deaths survive two restarts', () => {
  const output = execFileSync(process.execPath, [require.resolve('../scripts/inheritance-demo')], {encoding:'utf8'});
  assert.match(output, /PASS/);
  assert.match(output, /Jack inherited Grace's House from Leo/);
});

test('the normal midnight tick autosaves two complete estates together, including a separated spouse', t => {
  const {engine:e, load, file} = fixture(t);
  populateFamily(e);
  const marriage = e.marriages.current.get('carol');
  e.marriages.separate(e.partnerships.active.get(marriage.partnershipId));
  assert.equal(marriage.status, 'separated');
  e.mortality.config = {minAge:65,baseAnnualChance:1,annualIncrease:0,maxAnnualChance:1};
  resident(e, 'carol').birthDate = {year:-64,dayOfYear:6};
  resident(e, 'henry').birthDate = {year:-64,dayOfYear:6};
  const {minuteInterval, tickInterval, autoSaveInterval} = e.config.simulation;
  e.world.time = {day:5,hour:23,minute:59};
  e.world.tick = autoSaveInterval - 1;
  e.logicProgress = tickInterval - minuteInterval;
  e.save();
  let now = 0;
  e.now = () => now;
  e.start();
  try {
    e.setSpeed(5);
    now += minuteInterval / 5;
    e.sync();
  } finally { e.stop(); }
  // A premature save inside either death would have replaced this backup.
  assert.equal(JSON.parse(fs.readFileSync(file+'.bak')).time.day, 5);
  const restored = load();
  assert.equal(restored.world.time.day, 6);
  assert.equal(restored.world.deceased.length, 3);
  assert.ok(restored.world.deceased.every(c => c.estateProcessedAt.day === c.diedAt.day));
  assert.equal(restored.propertyOwnership.info('carol_house').owner.id, 'leo');
  assert.equal(restored.propertyOwnership.info('henry_house').owner.id, 'grace');
  assert.equal(events(restored).length, 4);
  assert.equal(restored.reproduction.lastCheckedDay, 6);
});

test('the spouse at death takes priority over children and former spouses, once per building', t => {
  const {engine:e, load, file} = fixture(t);
  populateFamily(e);
  assert.equal(e.propertyOwnership.info('alice_house').owner.id, 'carol'); // three children with the same birthday
  const carol = resident(e, 'carol');
  const before = e.getVisitMarker();
  const household = e.households.info('leo');
  const schedule = structuredClone(resident(e, 'leo').schedule);
  e.save();
  const snapshot = fs.readFileSync(file);
  assert.ok(e.mortality.die(carol, 50));
  const archived = e.world.deceased.find(c => c.id === 'carol');
  assert.deepEqual(archived.estateProcessedAt, archived.diedAt);
  assert.equal(e.mortality.die(carol, 50), false);
  assert.equal(e.propertyOwnership.settleEstate(archived, e.family), false);
  assert.deepEqual(fs.readFileSync(file), snapshot); // no mid-death writes
  const transfers = events(e).filter(ev => ev.metadata.from.id === 'carol');
  assert.deepEqual(transfers.map(ev => ev.metadata.buildingId).sort(), ['alice_house','carol_house']);
  for (const event of transfers) {
    assert.equal(event.metadata.to.id, 'leo');
    assert.equal(event.metadata.relationship, 'spouse');
    assert.equal(event.metadata.deathEventId, archived.deathEventId);
    assert.deepEqual(event.time, archived.diedAt);
    assert.ok(e.history.since(before.lastEventId).events.includes(event));
    for (const id of ['carol', 'leo']) {
      assert.ok(e.history.query({entity:id,kind:'character',type:'property_transferred'}).events.includes(event));
    }
  }
  e.save();
  const restored = load();
  assert.deepEqual(restored.households.info('leo'), household);
  assert.deepEqual(resident(restored, 'leo').schedule, schedule);
  assert.deepEqual(events(restored), events(e));
  assert.deepEqual(restored.propertyOwnership.info('alice_house').history.map(h => h.to.id), ['carol','leo']);
  assert.equal(restored.propertyOwnership.ownedBy('carol').length, 0);
  assert.equal(restored.propertyOwnership.ownedBy('henry').length, 1);
  assert.equal(restored.stats.llmCalls, 0);
});

test('a newborn inherits, retains its household and receives normal dependent care after restart', t => {
  const {engine:e, load} = fixture(t);
  e.reproduction.deliver({id:'pregnancy:11111111-1111-4111-8111-111111111111', parents:['alice','bob'], gestationalParent:'alice'});
  const child = e.world.characters.at(-1);
  const home = e.households.info(child.id);
  assert.equal(child.lifecycle, 'infant');
  e.mortality.die(resident(e, 'alice'), 80);
  e.save();
  const restored = load();
  const current = resident(restored, child.id);
  assert.equal(current.careArrangement, 'community');
  assert.equal(current.home, home.residenceId);
  assert.equal(restored.households.info(child.id).id, home.id);
  assert.equal(restored.getHousingSummary(child.id).residenceOwner.id, child.id);
  assert.deepEqual(current.schedule, {});
  assert.equal(events(restored)[0].metadata.relationship, 'child');
  assert.equal(restored.propertyOwnership.info('alice_house').owner.id, child.id);
});

test('the eldest child wins regardless of name or resident iteration order', t => {
  const {engine:e} = fixture(t);
  for (const id of ['bob','dave','emma']) resident(e,id).parentIds = ['alice'];
  resident(e,'bob').birthDate = {year:-20,dayOfYear:1};
  resident(e,'dave').birthDate = {year:-21,dayOfYear:4};
  resident(e,'emma').birthDate = {year:-21,dayOfYear:3};
  e.world.characters.reverse();
  e.mortality.die(resident(e,'alice'), 80);
  assert.equal(e.propertyOwnership.info('alice_house').owner.id, 'emma');
});

test('a living grandchild through a deceased child precedes parents and siblings', t => {
  const {engine:e, load} = fixture(t);
  resident(e,'alice').parentIds = ['bob'];
  resident(e,'grace').parentIds = ['alice'];
  resident(e,'dave').parentIds = ['grace'];
  resident(e,'emma').parentIds = ['bob'];
  e.mortality.die(resident(e,'grace'), 50);
  e.save();
  const restored = load();
  restored.mortality.die(resident(restored,'alice'), 80);
  const change = restored.propertyOwnership.info('alice_house').history[0];
  assert.equal(change.to.id, 'dave');
  assert.equal(change.inheritance.relationship, 'grandchild');
});

test('a living parent precedes a half-sibling, and missing or deceased relatives are skipped', t => {
  const {engine:e} = fixture(t);
  resident(e,'alice').parentIds = ['missing:parent','bob'];
  resident(e,'carol').parentIds = ['missing:parent','missing:other'];
  resident(e,'dave').parentIds = ['missing:parent','missing:third'];
  e.mortality.die(resident(e,'alice'), 70);
  assert.equal(events(e)[0].metadata.to.id, 'bob');
  assert.equal(events(e)[0].metadata.relationship, 'parent');
  e.mortality.die(resident(e,'carol'), 70);
  assert.equal(events(e)[1].metadata.to.id, 'dave');
  assert.equal(events(e)[1].metadata.relationship, 'half_sibling');
});

test('legacy titles held by a recorded deceased owner settle once on upgrade without rewriting old history', t => {
  const {engine:e, load, file} = fixture(t);
  populateFamily(e);
  e.save();
  const store = new StateManager(file);
  const saved = store.load();
  // Reconstruct a 26A snapshot with Alice still on the title after her death.
  delete saved.deceased[0].estateProcessedAt;
  saved.buildings.alice_house.ownership = {owner:{type:'individual',id:'alice'}, acquiredAt:null, history:[]};
  saved.history.events = saved.history.events.filter(ev => ev.metadata.milestone !== 'inheritance');
  saved.time.day = 8;
  store.saveRaw(saved);
  const upgraded = load();
  assert.deepEqual(upgraded.history.toJSON().events.slice(0,-1), saved.history.events);
  assert.equal(events(upgraded)[0].time.day, 8);
  assert.equal(events(upgraded)[0].metadata.to.id, 'carol');
  assert.equal(upgraded.world.deceased[0].diedAt.day, 5);
  assert.equal(upgraded.world.deceased[0].estateProcessedAt.day, 8);
  upgraded.save();
  assert.deepEqual(events(load()), events(upgraded));
  assert.deepEqual(store.load().buildings.alice_house.ownership.owner, {type:'individual',id:'carol'});
});

test('a failed multi-building history write rolls back the whole estate and can be retried', t => {
  const {engine:e, load} = fixture(t);
  e.propertyOwnership.transfer('bakery',{type:'individual',id:'alice'},'setup');
  const record = e.history.record.bind(e.history);
  let n = 0;
  e.history.record = event => {
    if (event.type === 'property_transferred' && ++n === 2) throw Error('write failed');
    return record(event);
  };
  assert.throws(() => e.mortality.die(resident(e,'alice'), 80), /write failed/);
  assert.equal(e.propertyOwnership.ownedBy('alice').length, 2);
  assert.equal(e.world.deceased[0].estateProcessedAt, undefined);
  assert.equal(events(e).length, 0);
  e.save();
  const restored = load();
  assert.equal(events(restored).length, 2);
  assert.equal(restored.propertyOwnership.ownedBy('alice').length, 0);
});

test('mismatched inheritance and death references fail before the save can be overwritten', t => {
  const {engine:e, load, file} = fixture(t);
  populateFamily(e);
  e.save();
  const store = new StateManager(file);
  const saved = store.load();
  saved.history.events.find(ev => ev.metadata.milestone === 'inheritance').metadata.deathEventId = 'missing';
  store.saveRaw(saved);
  const original = fs.readFileSync(file);
  assert.throws(load, /Inconsistent inheritance/);
  assert.deepEqual(fs.readFileSync(file), original);
});
