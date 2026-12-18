const { World } = require('./world');
const { Character } = require('./character');
const { NeedsManager } = require('./needs');
const { PathFinder } = require('./pathfinding');
const { ActionManager } = require('./actions');
const { Scheduler } = require('./scheduler');
const { InteractionManager } = require('./interactions');
const { DramaEngine } = require('./dramaEngine');
const { LLMBatcher } = require('../llm/batcher');
const { StateManager } = require('../persistence/stateManager');
const { WorldHistory } = require('../history/worldHistory');
const { HistoricalEventIntegration } = require('../history/eventIntegration');
const { randomUUID } = require('node:crypto');
const { TownStatistics } = require('../statistics/townStatistics');
const { Inventories } = require('../resources/inventories');
const { Production } = require('../resources/production');
const { FoodEconomy } = require('../resources/foodEconomy');
const { PropertyOwnership } = require('../property/ownership');
const { Calendar } = require('./calendar');
const { migrateBirthDates, recordBirthdayMilestones } = require('./aging');
const { Partnerships } = require('./partnerships');
const { Marriages } = require('./marriages');
const { Households } = require('./households');
const { Reproduction } = require('./reproduction');
const { Development, isAdult, isInfant } = require('./development');
const { Mortality } = require('./mortality');
const { FamilyGraph } = require('./family');

class SimulationEngine {
  constructor(config, wss, now = () => performance.now(), stateManager = new StateManager()) {
    this.now = now;
    this.config = config;
    this.wss = wss;
    this.paused = false;
    this.speed = 1;
    this.tickTimeout = null;
    this.lastScheduleHour = -1;
    this.running = false;
    this.lastUpdate = null;
    this.minuteProgress = 0;
    this.logicProgress = 0;
    this.movementProgress = 0;

    // Stats
    this.stats = {
      totalTicks: 0,
      llmCalls: 0,
      llmTokensIn: 0,
      llmTokensOut: 0,
      startTime: Date.now()
    };

    // Initialize world
    this.stateManager = stateManager;
    const savedState = this.stateManager.load();
    this.worldId = savedState?.worldId || randomUUID();
    this.world = new World(config);

    if (savedState) {
      this.restoreState(savedState);
      console.log(`Restored state at tick ${this.world.tick}`);
    }

    this.calendar = new Calendar(this.world, config.calendar, savedState?.calendar);
    migrateBirthDates(this.world.characters, this.calendar);
    this.townStatistics = new TownStatistics(savedState?.townStatistics);
    this.inventories = new Inventories(this.world, savedState?.inventories);
    this.production = new Production(this.world, this.inventories, config.production, savedState?.production);
    this.history = new WorldHistory(this.world, savedState?.history);
    this.foodEconomy = new FoodEconomy(this.world, this.inventories, this.history, config.foodEconomy, savedState?.foodEconomy);
    this.production.foodAvailable = () => this.foodEconomy.canServe();
    for(const person of this.world.deceased){
      const event=this.history.get(person.deathEventId);
      if(!event||event.type!=='death'||event.metadata.characterId!==person.id||event.metadata.ageAtDeath!==person.ageAtDeath||event.time.day!==person.diedAt.day||event.time.hour!==person.diedAt.hour||event.time.minute!==person.diedAt.minute)throw new Error('Deceased resident has inconsistent death history');
    }
    this.development = new Development(this.world, this.calendar, this.history, config.lifecycle, savedState?.development);
    this.historyIntegration = new HistoricalEventIntegration(this.history, savedState?.historyIntegration);
    this.partnerships = new Partnerships(this.world, this.calendar, this.history, savedState?.partnerships);
    this.marriages = new Marriages(this.world, this.calendar, this.history, this.partnerships, savedState?.marriages);
    this.partnerships.marriages = this.marriages;
    this.family = new FamilyGraph(this.world, this.marriages, this.calendar);
    this.partnerships.family = this.family;
    this.marriages.family = this.family;
    this.households = new Households(this.world, this.worldId, this.calendar, this.history, this.partnerships,
      savedState?.households, {capacityByType: savedState ? undefined : config.housing?.capacityByType,
        adultAge: this.development.boundaries.adultAge});
    this.propertyOwnership = new PropertyOwnership(this.world, this.history, () => this.save());
    if (savedState) this.propertyOwnership.settleLegacyEstates(this.family);
    this.partnerships.households = this.households;
    this.reproduction = new Reproduction(this.world, this.calendar, this.history, this.partnerships, this.households, config.reproduction, savedState?.reproduction);
    this.reproduction.family = this.family;
    this.households.pendingBirths = () => this.reproduction.pending;
    this.mortality = new Mortality(this, config.mortality);
    this.calendar.on('day', date => this.development.dayStarted(date));
    this.calendar.on('day', date => recordBirthdayMilestones(this.world.characters, this.historyIntegration, date));
    this.calendar.on('day', date => this.partnerships.prune(date.absoluteDay));
    this.calendar.on('day', date => this.marriages.prune(date.absoluteDay));
    // Account for newly vacant homes before trying to deliver a pending birth.
    this.calendar.on('day', date => this.mortality.dayStarted(date));
    this.calendar.on('day', date => this.households.dayStarted(date.absoluteDay));
    this.calendar.on('day', date => this.reproduction.dayStarted(date.absoluteDay));
    this.calendar.on('day', date => this.foodEconomy.dayStarted(date.absoluteDay));

    // Initialize subsystems
    this.pathFinder = new PathFinder(this.world);
    this.needsManager = new NeedsManager(config);
    this.actionManager = new ActionManager(this.world, this.pathFinder);
    this.scheduler = new Scheduler(config);
    this.interactions = new InteractionManager();
    this.dramaEngine = new DramaEngine(this.world);
    this.dramaEngine.family = this.family;
    this.llmBatcher = new LLMBatcher(config, this.world, this.stats);

    // Wire drama engine into subsystems
    this.interactions.dramaEngine = this.dramaEngine;
    this.interactions.historyIntegration = this.historyIntegration;
    this.interactions.partnerships = this.partnerships;
    this.interactions.marriages = this.marriages;
    this.interactions.households = this.households;
    this.interactions.family = this.family;
    this.dramaEngine.historyIntegration = this.historyIntegration;
    this.llmBatcher.promptBuilder.dramaEngine = this.dramaEngine;

    // Restore drama state if saved
    if (savedState && savedState.drama) {
      this.dramaEngine.fromJSON(savedState.drama);
    }

    // Social action types that update relationships
    this.socialActions = new Set([
      'chat', 'greet', 'flirt', 'argue', 'gift',
      'confess', 'comfort', 'confront', 'apologize', 'forgive', 'gossip'
    ]);
    if (!savedState) this.initializeNewWorld();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastUpdate = this.now();
    this.scheduleTick();
  }

  // All elapsed values are measured at 1x speed. Monotonic time and retained
  // fractional progress keep pauses, speed changes and delayed timers accurate.
  sync(now = this.now()) {
    if (!this.running || this.paused) return;
    let remaining = Math.max(0, now - this.lastUpdate) * this.speed;
    this.lastUpdate = now;
    const { tickInterval, movementInterval, minuteInterval } = this.config.simulation;
    while (remaining > 0.000001) {
      const step = Math.min(remaining, tickInterval - this.logicProgress,
        movementInterval - this.movementProgress, minuteInterval - this.minuteProgress);
      this.logicProgress += step;
      this.movementProgress += step;
      this.minuteProgress += step;
      remaining -= step;
      if (this.minuteProgress >= minuteInterval - 0.000001) {
        this.minuteProgress = 0;
        const completedDay = this.world.time.day;
        this.world.advanceClock(1);
        if (this.world.time.day !== completedDay) {
          this.townStatistics.observe(completedDay, this.world.characters.length);
          this.calendar.dayStarted(this.world.time.day);
        }
      }
      if (this.movementProgress >= movementInterval - 0.000001) {
        this.movementProgress = 0;
        this.moveCharacters();
      }
      if (this.logicProgress >= tickInterval - 0.000001) {
        this.logicProgress = 0;
        this.tick();
      }
    }
  }

  scheduleTick() {
    if (!this.running || this.paused) return;
    const { tickInterval, movementInterval } = this.config.simulation;
    const delay = Math.min(tickInterval - this.logicProgress, movementInterval - this.movementProgress) / this.speed;
    this.tickTimeout = setTimeout(() => {
      this.tickTimeout = null;
      this.sync();
      this.broadcastState();
      this.scheduleTick();
    }, Math.max(1, delay));
  }

  stop() {
    this.sync();
    this.running = false;
    if (this.tickTimeout) clearTimeout(this.tickTimeout);
    this.tickTimeout = null;
  }

  setSpeed(speed) {
    this.sync();
    if (this.tickTimeout) clearTimeout(this.tickTimeout);
    this.tickTimeout = null;
    this.paused = speed === 0;
    if (speed !== 0) this.speed = speed;
    this.lastUpdate = this.now();
    this.scheduleTick();
    this.broadcastState();
  }

  togglePause() {
    this.setSpeed(this.paused ? this.speed : 0);
  }

  moveCharacters() {
    for (const char of this.world.characters) {
      if (!char.path.length) continue;
      const result = this.actionManager.executeAction(char);
      if (result === 'arrived') {
        const building = this.world.buildings[char.location];
        this.world.addLog({ char: char.id, text: `${char.name} arrives at ${building?.name || char.location}` });
      }
    }
  }

  // Initialize only a newly created world; restored worlds keep their saved state.
  initializeNewWorld() {
    for (const char of this.world.characters) {
      const home = this.world.buildings[char.home];
      if (!home || home.type !== 'home' || !Array.isArray(home.door)) continue;
      char.pos = { x: home.door[0], y: home.door[1] };
      char.location = char.home;
      char.inside = true;
      char.activity = 'idle';
      char.activityData = { ticksRemaining: 0 };
      char.path = [];
      char.walking = false;
    }
    const adults = this.world.characters.filter(isAdult);
    const mobile = this.world.characters.filter(c => !isInfant(c));
    this.processSchedules(adults, mobile);
    for (const { character } of this.scheduler.evaluate(adults, this.world)) {
      const decision = this.llmBatcher.generateFallback(character);
      if (decision.action) this.actionManager.assignAction(character, decision.action);
    }
  }

  processSchedules(adults, mobile) {
    const currentHour = this.world.time.hour;
    const assigned = new Set();
    if (currentHour !== this.lastScheduleHour) {
      this.lastScheduleHour = currentHour;
      for (const char of adults) {
        const schedAction = this.actionManager.handleSchedule(char, currentHour);
        if (schedAction) {
          this.actionManager.assignAction(char, schedAction);
          assigned.add(char);
          if (schedAction.type === 'goto' && schedAction.target) {
            const building = this.world.buildings[schedAction.target];
            const bName = building?.name || schedAction.target;
            this.world.addLog({
              char: char.id,
              text: `${char.name} heads to ${bName}`
            });
          } else if (schedAction.type === 'work') {
            this.world.addLog({
              char: char.id,
              text: `${char.name} starts working`
            });
          }
        }
      }
      for (const char of mobile) if (!isAdult(char)) this.development.schedule(char, currentHour, this.actionManager, this.interactions, this.dramaEngine);
    }
    return assigned;
  }

  tick() {
    this.stats.totalTicks++;
    this.world.tick++;

    // 2. Decay needs
    const adults = this.world.characters.filter(isAdult);
    const mobile = this.world.characters.filter(c => !isInfant(c));
    this.foodEconomy.prepare(mobile);
    this.needsManager.decayAll(mobile);
    this.production.tick(adults);

    // 3. Execute current actions
    for (const char of mobile) {
      const result = char.path.length ? 'moving' : this.actionManager.executeAction(char);

      if (result === 'arrived') {
        const dest = char.location;
        const building = this.world.buildings[dest];
        const bName = building?.name || dest;
        this.world.addLog({
          char: char.id,
          text: `${char.name} arrives at ${bName}`
        });
      } else if (result === 'stuck_reset') {
        this.world.addLog({
          char: char.id,
          text: `${char.name} got lost and stops to look around`
        });
      } else if (result === 'completed') {
        const mem = `${char.activity}.t${this.world.tick}`;
        char.addMemory(mem);
      }
    }

    // 4. Check critical needs (auto-eat, auto-sleep)
    for (const char of adults) {
      const override = this.needsManager.checkCritical(char, this.world, this.foodEconomy.canServe());
      if (override) {
        this.actionManager.assignAction(char, override);
        this.world.addLog({
          char: char.id,
          text: `${char.name} urgently needs to ${override.then || override.type}`
        });
      }
    }

    // 5. Handle schedule-driven actions
    const scheduled = this.processSchedules(adults, mobile);

    // 5.5 Update drama engine
    this.dramaEngine.update(this.world.tick);

    // 6. Detect decision points
    const decisions = this.scheduler.evaluate(adults, this.world)
      .filter(decision => this.world.time.hour !== 7 || !scheduled.has(decision.character));

    // 7-8. LLM batch decisions (async, non-blocking)
    if (decisions.length > 0) {
      try {
        const results = this.llmBatcher.decide(decisions);
        for (const result of results) {
          if (result.action) {
            const aiActionType = result.source === 'llm' ? result.action.type : null;
            // BUG-19: Validate goto targets before assigning
            if (result.action.type === 'goto' && result.action.target) {
              const building = this.world.buildings[result.action.target];
              if (!building || !building.door) {
                // Invalid target -- fall back to wander
                result.action = { type: 'wander' };
              }
            }

            // Validate social action targets
            if (result.action.target && this.socialActions.has(result.action.type)) {
              const targetChar = this.world.characters.find(c => c.id === result.action.target);
              if (!targetChar || isInfant(targetChar)) {
                // Try matching by name
                const byName = this.world.characters.find(c =>
                  !isInfant(c) && (c.name.toLowerCase() === result.action.target ||
                  c.id === result.action.target)
                );
                if (byName) {
                  result.action.target = byName.id;
                } else {
                  result.action = { type: 'idle' };
                }
              }
            }

            // Apply the same pacing and context checks to rule-based and AI choices.
            const targetChar = this.world.characters.find(c => c.id === result.action.target);
            if (targetChar && !isAdult(targetChar) && !['chat','greet','gift','comfort','apologize','forgive'].includes(result.action.type)) {
              result.action = {type:'idle'}; result.say = null; result.think = null; result.emotion = null;
            }
            if (targetChar && ['flirt','confess'].includes(result.action.type) && this.family.prohibited(result.character,targetChar)) {
              result.action = this.dramaEngine.canInteract(result.character,targetChar) ? {type:'chat',target:targetChar.id} : {type:'idle'};
              result.say = null; result.think = null; result.emotion = null;
            }
            if (!this.dramaEngine.allowAction(result.character, targetChar, result.action.type)) {
              result.action = this.dramaEngine.canInteract(result.character, targetChar)
                ? { type: 'chat', target: targetChar.id } : { type: 'idle' };
              result.say = null;
              result.think = null;
              result.emotion = null;
            }

            this.actionManager.assignAction(result.character, result.action);
            if (aiActionType) this.llmBatcher.noteApplied(result.action.type === aiActionType);

            if (result.action.type === 'goto' && result.action.target) {
              const building = this.world.buildings[result.action.target];
              const bName = building?.name || result.action.target;
              this.world.addLog({
                char: result.character.id,
                text: `${result.character.name} heads to ${bName}`
              });
            } else if (result.action.type === 'work') {
              this.world.addLog({
                char: result.character.id,
                text: `${result.character.name} starts working`
              });
            }

            // Log social actions
            if (this.socialActions.has(result.action.type) && result.action.target) {
              const targetChar = this.world.characters.find(c => c.id === result.action.target);
              const targetName = targetChar ? targetChar.name : result.action.target;
              const actionLabels = {
                chat: 'is chatting with', greet: 'greets', flirt: 'is flirting with',
                argue: 'argues with', gift: 'gives a gift to', confess: 'confesses feelings to',
                comfort: 'comforts', confront: 'confronts', apologize: 'apologizes to',
                forgive: 'forgives', gossip: 'is gossiping with', teach: 'is teaching',
                trade: 'trades with', spy: 'is watching', avoid: 'avoids'
              };
              const label = actionLabels[result.action.type] || result.action.type;
              this.world.addLog({
                char: result.character.id,
                text: `${result.character.name} ${label} ${targetName}`
              });
            }

            // Log interesting solo actions
            const soloLogActions = {
              dance: 'starts dancing', sing: 'starts singing', cry: 'is crying',
              laugh: 'is laughing', celebrate: 'is celebrating', stormOff: 'storms off angrily',
              craft: 'is crafting', fish: 'is fishing', garden: 'is gardening',
              explore: 'goes exploring', stargaze: 'is stargazing', perform: 'puts on a performance',
              pray: 'is praying', play: 'is playing', relax: 'is relaxing',
              eat: 'is eating', drink: 'is having a drink', think: 'is deep in thought'
            };
            if (soloLogActions[result.action.type] && !result.action.target) {
              const loc = result.character.location;
              const bldg = loc ? this.world.buildings[loc] : null;
              const where = bldg ? ` at ${bldg.name}` : '';
              this.world.addLog({
                char: result.character.id,
                text: `${result.character.name} ${soloLogActions[result.action.type]}${where}`
              });
            }

            if (result.say) {
              result.character.setSay(result.say, this.world.tick);
              this.world.addLog({
                char: result.character.id,
                text: `${result.character.name} says: "${result.say}"`
              });
            }
            if (result.think) {
              result.character.setThink(result.think, this.world.tick);
            }

            // Set mood from EMO field
            if (result.emotion) {
              result.character.setMood(result.emotion, this.world.tick);
            }

            result.character.lastDecisionTick = this.world.tick;
            result.character.pendingDecision = false;

            // 9. Update relationships for social actions
            if (this.socialActions.has(result.action.type) && result.action.target) {
              const targetChar = this.world.characters.find(c => c.id === result.action.target);
              if (targetChar) {
                this.interactions.updateRelationship(result.character, targetChar, result.action.type);
                result.character.addMemory(`${result.action.type}.${result.action.target}.t${this.world.tick}`);
              }
            }
          }
        }
      } catch (err) {
        console.error('LLM batch error:', err.message);
        // Fallback: assign idle to all
        for (const d of decisions) {
          d.character.activity = 'idle';
          d.character.activityData = { ticksRemaining: 2 };
        }
      }
    }

    // 10. Auto-save
    if (this.world.tick % this.config.simulation.autoSaveInterval === 0) {
      this.save();
    }


  }

  broadcastState() {
    if (!this.wss) return;
    const state = {
      type: 'tick',
      timing: this.getTiming(),
      tick: this.world.tick,
      time: { ...this.world.time },
      visitMarker: this.getVisitMarker(),
      calendar: this.calendar?.current(),
      phase: this.world.phase,
      timeString: this.world.getTimeString(),
      characters: this.world.characters.map(c => ({ ...c.toSummary(this.calendar), partnerId: this.partnerships?.partnerOf(c.id) ?? null, ...this.marriages?.info(c.id), ...this.getHousingSummary(c.id) })),
      log: this.world.activityLog.slice(-100),
      drama: this.getDramaDisplayState()
    };
    this.wss.broadcast(state);
  }

  getTiming() {
    return { minuteProgress: this.minuteProgress, minuteInterval: this.config.simulation.minuteInterval,
      movementInterval: this.config.simulation.movementInterval, speed: this.speed, paused: this.paused || !this.running };
  }

  getDramaDisplayState() {
    const displayStory = s => ({
      id: s.id, type: s.type, title: s.title, description: s.description,
      outcome: s.outcome, resolution: s.resolution, participants: s.participants,
      phase: s.phase, tension: s.tension, startTick: s.startTick,
      startDay: s.startDay, resolutionDay: s.resolutionDay, resolvedDay: s.resolvedDay
    });
    const resolved = this.dramaEngine.resolvedStorylines;
    // Older saves have no resolution dates; the engine appends them in resolution order.
    const dated = resolved.every(s => Number.isFinite(s.resolutionDay ?? s.resolvedDay));
    const recent = dated ? resolved.slice().sort((a, b) =>
      (a.resolutionDay ?? a.resolvedDay) - (b.resolutionDay ?? b.resolvedDay)) : resolved;
    return {
      townMood: this.dramaEngine.townMood,
      activeStorylines: this.dramaEngine.activeStorylines.map(displayStory),
      resolvedStorylines: recent.slice(-10).map(displayStory)
    };
  }

  getState() {
    this.sync();
    const world = this.world.toJSON(this.calendar);
    world.characters = world.characters.map(c => ({ ...c, partnerId: this.partnerships?.partnerOf(c.id) ?? null, ...this.marriages?.info(c.id), ...this.getHousingSummary(c.id) }));
    return { ...world, timing: this.getTiming(), drama: this.getDramaDisplayState(), visitMarker: this.getVisitMarker(), calendar: this.calendar?.current() };
  }

  getVisitMarker() { return { worldId: this.worldId, lastEventId: this.history?.lastId() ?? null,
    eventCount: this.history?.count() ?? 0, time: { ...this.world.time } }; }

  getHousingSummary(id) {
    const row=this.households?.byMember.get(id);
    return {householdId:row?.id ?? null,householdResidenceId:row?.residenceId ?? null,
      residenceOwner:row?.residenceId ? this.propertyOwnership?.displayFor(row.residenceId) ?? null : null,
      ownedProperties:this.propertyOwnership?.ownedBy(id) ?? []};
  }

  getStats() {
    this.sync();
    return {
      ...this.stats,
      aiBudget: this.llmBatcher.status(),
      uptime: Date.now() - this.stats.startTime,
      paused: this.paused,
      speed: this.speed,
      tick: this.world.tick,
      time: this.world.getTimeString(),
      calendar: this.calendar.current(),
      drama: {
        townMood: this.dramaEngine.townMood,
        activeStorylines: this.dramaEngine.activeStorylines.length,
        resolvedStorylines: this.dramaEngine.resolvedStorylines.length
      }
    };
  }

  save() {
    // Validate direct parentage before writing; derived relationships are not saved.
    this.family.rebuild();
    // Save drama state alongside world state
    const worldData = this.world.toJSON();
    worldData.version = 1;
    worldData.worldId = this.worldId;
    worldData.calendar = this.calendar.toJSON();
    worldData.activityLog = this.world.activityLog;
    worldData.lastScheduleHour = this.lastScheduleHour;
    worldData.timingProgress = { minute: this.minuteProgress, logic: this.logicProgress, movement: this.movementProgress };
    worldData.characters = this.world.characters.map(c => ({ ...c, path: [...c.path] }));
    worldData.drama = this.dramaEngine.toJSON();
    worldData.history = this.history.toJSON();
    worldData.townStatistics = this.townStatistics.toJSON();
    worldData.inventories = this.inventories.toJSON();
    worldData.production = this.production.toJSON();
    worldData.foodEconomy = this.foodEconomy.toJSON();
    worldData.historyIntegration = this.historyIntegration.toJSON();
    worldData.partnerships = this.partnerships.toJSON();
    worldData.marriages = this.marriages.toJSON();
    worldData.households = this.households.toJSON();
    worldData.reproduction = this.reproduction.toJSON();
    worldData.development = this.development.toJSON();
    worldData.deceased = this.world.deceased;
    this.stateManager.saveRaw(worldData);
  }

  restoreState(saved) {
    if(saved.deceased!==undefined){
      if(!Array.isArray(saved.deceased)||saved.deceased.some(c=>!c||typeof c.id!=='string'||!c.deceased||!c.diedAt||!Number.isSafeInteger(c.ageAtDeath))||new Set(saved.deceased.map(c=>c.id)).size!==saved.deceased.length||saved.deceased.some(c=>saved.characters.some(living=>living.id===c.id)))throw new Error('Invalid deceased resident archive');
      this.world.deceased=structuredClone(saved.deceased);
    }
    this.world.tick = saved.tick;
    const progress = saved.timingProgress || {};
    this.minuteProgress = Math.max(0, Math.min(Number(progress.minute) || 0, this.config.simulation.minuteInterval - 0.001));
    this.logicProgress = Math.max(0, Math.min(Number(progress.logic) || 0, this.config.simulation.tickInterval - 0.001));
    this.movementProgress = Math.max(0, Math.min(Number(progress.movement) || 0, this.config.simulation.movementInterval - 0.001));
    this.lastScheduleHour = saved.lastScheduleHour ?? -1;
    if (saved.time) this.world.time = saved.time;
    if (saved.phase) this.world.phase = saved.phase;
    if (saved.grid && saved.gridWidth && saved.gridHeight) {
      this.world.grid = saved.grid;
      this.world.gridWidth = saved.gridWidth;
      this.world.gridHeight = saved.gridHeight;
    }
    if (saved.buildings) this.world.buildings = saved.buildings;
    if (saved.characters) {
      this.world.characters = saved.characters.map(data => {
        const original = this.world.characters.find(c => c.id === data.id);
        const character = original || new Character({ ...data, personality: data.personality || [] }, data.pos || { x: 0, y: 0 });
        Object.assign(character, data);
        character.path = Array.isArray(data.path) ? data.path : [];
        character.pendingDecision = false;
        return character;
      });
    }
    if (saved.activityLog) this.world.activityLog = saved.activityLog;
    if (this.family) this.family.rebuild();
  }
}

module.exports = { SimulationEngine };
