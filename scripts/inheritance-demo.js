#!/usr/bin/env node
// Run the family fixture and its successors in a disposable world only.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { SimulationEngine } = require('../server/simulation/engine');
const { StateManager } = require('../server/persistence/stateManager');
const { populateFamily } = require('../test/fixtures/family-fixture');
const config = require('../config/default.json');

process.env.LLM_DAILY_LIMIT = '0';
delete process.env.LLM_API_KEY_FILE;
process.env.CALENDAR_DAYS_PER_YEAR = '12';
process.env.MORTALITY_MIN_AGE = '50';
process.env.MORTALITY_BASE_ANNUAL_CHANCE = '1';
process.env.MORTALITY_MAX_ANNUAL_CHANCE = '1';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'willow-inheritance-'));
try {
  const load = () => new SimulationEngine(config, null, () => 0, new StateManager(path.join(dir, 'world.json')));
  let engine = populateFamily(load());
  // Alice died on day 5. Her daughter Carol also owns the home occupied by Grace.
  engine.propertyOwnership.transfer('grace_house', {type:'individual', id:'carol'}, 'demo-grace-house');
  const home = engine.households.info('grace');
  const title = () => engine.propertyOwnership.info('alice_house');
  assert.equal(title().owner.id, 'carol');
  console.log(title().history[0].inheritance.description);
  for (const [id, day] of [['carol', 6], ['leo', 7]]) {
    engine.world.characters.find(c => c.id === id).birthDate = {year:-49, dayOfYear:day};
  }
  for (const [day, heir, expectedCount] of [[6, 'leo', 3], [7, 'jack', 4]]) {
    engine.world.time = {day, hour:0, minute:0};
    engine.calendar.dayStarted(day);
    const estate = engine.history.query({type:'property_transferred', fromDay:day}).events;
    assert.equal(estate.length, expectedCount);
    assert.ok(estate.every(e => e.metadata.to.id === heir && e.metadata.milestone === 'inheritance'));
    for (const event of estate) console.log(`Day ${day} · ${event.description} (${event.metadata.relationship})`);
    const before = engine.history.toJSON();
    engine.save();
    engine = load();
    engine.calendar.dayStarted(day);
    assert.deepEqual(engine.history.toJSON(), before);
    assert.equal(title().owner.id, heir);
    assert.equal(engine.propertyOwnership.info('grace_house').owner.id, heir);
    assert.deepEqual(engine.households.info('grace'), home);
    console.log(`Restart verified. Owner of Grace's House: ${engine.propertyOwnership.info('grace_house').displayOwner.name}. Occupant: Grace.`);
  }
  assert.deepEqual(title().history.map(change => change.to.id), ['carol','leo','jack']);
  console.log("PASS · Alice's House passed to Carol, Leo, then Jack. No duplicate events after either restart.");
} finally {
  fs.rmSync(dir, {recursive:true, force:true});
}
