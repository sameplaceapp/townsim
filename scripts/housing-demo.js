#!/usr/bin/env node
// Disposable calendar scenario. No server, production save or AI required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SimulationEngine } = require('../server/simulation/engine');
const { StateManager } = require('../server/persistence/stateManager');
const config = require('../config/default.json');

process.env.LLM_DAILY_LIMIT = '0';
delete process.env.LLM_API_KEY_FILE;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'willow-housing-'));
const file = path.join(dir, 'world.json');
const load = () => new SimulationEngine(config, null, () => 0, new StateManager(file));
const keep = process.argv.includes('--keep');
try {
  let engine = load();
  const advance = day => {
    engine.world.time = {day, hour:0, minute:0};
    engine.calendar.dayStarted(day);
  };
  const results = [];
  function inspect(stage) {
    const h = engine.households.housingDemand();
    results.push({stage, residents:engine.world.characters.length, places:h.totalCapacity,
      occupied:h.occupiedCapacity, vacant:h.vacantResidences, unhoused:h.unhousedHouseholds,
      crowded:h.overcrowdedHouseholds, expecting:h.pendingBirths, moves:h.plannedMoves,
      homesNeeded:h.additionalUnits, spareHomes:h.surplusUnits});
    return h;
  }

  // A parent already expecting a child now lives in a one-person home.
  // The fixture seeds the pregnancy, then uses normal delivery and moving rules.
  engine.world.buildings.alice_house.capacity = 1;
  const household = engine.households.info('alice').id;
  assert.equal(inspect('Founders').needsHousing, false);
  engine.reproduction.pending.push({
    id:'pregnancy:11111111-1111-4111-8111-111111111111', parents:['alice','bob'],
    gestationalParent:'alice', startedDay:1, dueDay:5, residenceId:'alice_house'
  });
  for (let day=2; day<=5; day++) advance(day);
  assert.deepEqual(inspect('Birth waiting').capacityTargets, [2]);
  assert.equal(engine.world.characters.length, 12);
  engine.save();
  if (keep) fs.copyFileSync(file, path.join(dir, 'shortage.json'));
  engine = load();

  // Established partners decide to share Carol's home after three interactions.
  const [carol,dave] = ['carol','dave'].map(id => engine.world.characters.find(c => c.id === id));
  const pair = {id:'housing-demo', partners:[carol.id,dave.id], startedDay:1};
  engine.partnerships.active.set(pair.id,pair);
  for (const [a,b] of [[carol,dave],[dave,carol]]) {
    engine.partnerships.byCharacter.set(a.id,pair);
    a.relationships[b.id] = {affection:7,trust:7,attraction:6,interactionCount:12,tag:'friend',level:7};
  }
  for (let day=6; day<=15; day++) {
    advance(day);
    if (day>=13) engine.households.onInteraction(day%2?carol:dave, day%2?dave:carol, 'chat');
  }
  const vacant = inspect('Dave moved in with Carol');
  assert.equal(vacant.vacantResidences, 1);
  assert.equal(vacant.additionalUnits, 0);
  assert.equal(vacant.plannedMoves, 1);
  advance(16);
  const settled = inspect('Alice moved and gave birth');
  assert.equal(engine.world.characters.length, 13);
  assert.equal(settled.surplusUnits, 1);
  engine.save();
  engine = load();
  assert.deepEqual(inspect('After restart'), settled);
  const family = engine.households.info('alice');
  assert.equal(family.id, household);
  assert.equal(family.residenceId, 'dave_house');
  assert.equal(family.members.length, 2);
  const milestones = engine.history.query({type:'community_event'}).events
    .map(e => e.metadata.milestone).filter(name => name?.startsWith('housing_'));
  assert.deepEqual(milestones, ['housing_shortage','housing_recovery']);
  console.table(results);
  console.log('PASS · Alice and her child live in Dave’s former home. One shortage, one recovery, no new buildings.');
  if (keep) console.log(`Disposable snapshots in ${dir} (shortage.json and world.json)`);
} finally {
  if (!keep) fs.rmSync(dir, {recursive:true, force:true});
}
