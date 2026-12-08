const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// The simulation captures randomUUID at module load. Fix it as well as
// Math.random so birth and family-planning outcomes are reproducible.
let nextId = 0;
const originalUUID = crypto.randomUUID;
crypto.randomUUID = () => `00000000-0000-4000-8000-${(++nextId).toString(16).padStart(12, '0')}`;
const { SimulationEngine } = require('../server/simulation/engine');
const { StateManager } = require('../server/persistence/stateManager');
crypto.randomUUID = originalUUID;
const config = require('../config/default.json');

test('an unattended town forms families and records drama across a real save and restart without AI', { timeout: 120000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'willow-autonomous-'));
  const file = path.join(dir, 'state.json');
  const oldRandom = Math.random;
  const oldUrl = process.env.LLM_BASE_URL;
  const oldLimit = process.env.LLM_DAILY_LIMIT;
  let random = 1, now = 0, engine;
  Math.random = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; };
  delete process.env.LLM_BASE_URL;
  process.env.LLM_DAILY_LIMIT = '0';
  const advance = days => {
    engine.start();
    now += days * 1440 * config.simulation.minuteInterval;
    engine.sync();
    engine.stop();
  };
  try {
    engine = new SimulationEngine(config, null, () => now, new StateManager(file));
    assert.equal(engine.llmBatcher.enabled, false);
    const saveRaw = engine.stateManager.saveRaw.bind(engine.stateManager);
    engine.stateManager.saveRaw = () => {}; // No disk writes for every simulated hour.
    advance(120);
    const atSave = { day: engine.world.time.day, ids: engine.world.characters.map(c => c.id),
      history: engine.history.count(), partnerships: structuredClone(engine.partnerships.toJSON()),
      households: structuredClone(engine.households.toJSON()) };
    engine.stateManager.saveRaw = saveRaw;
    engine.save();
    engine = new SimulationEngine(config, null, () => now, new StateManager(file));
    assert.equal(engine.world.time.day, atSave.day);
    assert.deepEqual(engine.world.characters.map(c => c.id), atSave.ids);
    assert.equal(engine.history.count(), atSave.history);
    assert.deepEqual(JSON.parse(JSON.stringify(engine.partnerships.toJSON())), atSave.partnerships);
    assert.deepEqual(JSON.parse(JSON.stringify(engine.households.toJSON())), atSave.households);
    engine.stateManager.saveRaw = () => {};
    advance(87);
    const events = engine.history.toJSON().events;
    const count = milestone => events.filter(e => e.metadata?.milestone === milestone || e.type === milestone).length;
    assert.ok(count('partnership_formed') > 0, 'no partnership formed autonomously');
    assert.ok(count('household_formed') > 0, 'no partners shared a residence');
    assert.ok(count('marriage') > 0, 'no marriage formed autonomously');
    assert.ok(count('birth') > 0, 'no child was born autonomously');
    assert.ok(engine.dramaEngine.storylineCounter > 0, 'no storyline was created');
    assert.ok(engine.dramaEngine.storylineCounter <= 18, 'storylines are being generated too frequently');
    assert.equal(engine.stats.llmCalls, 0);
    assert.equal(engine.households.byMember.size, engine.world.characters.length);
    for (const person of engine.world.characters) assert.ok(engine.households.info(person.id));
    const finalIds = engine.world.characters.map(c => c.id);
    const finalCount = engine.history.count();
    engine.stateManager.saveRaw = engine.stateManager.constructor.prototype.saveRaw.bind(engine.stateManager);
    engine.save();
    engine = new SimulationEngine(config, null, () => now, new StateManager(file));
    assert.deepEqual(engine.world.characters.map(c => c.id), finalIds);
    assert.equal(engine.history.count(), finalCount);
    assert.equal(engine.history.toJSON().events.filter(e => e.type === 'birth').length, count('birth'));
  } finally {
    engine?.stop();
    Math.random = oldRandom;
    if (oldUrl === undefined) delete process.env.LLM_BASE_URL; else process.env.LLM_BASE_URL = oldUrl;
    if (oldLimit === undefined) delete process.env.LLM_DAILY_LIMIT; else process.env.LLM_DAILY_LIMIT = oldLimit;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
