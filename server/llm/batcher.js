const { LLMClient } = require('./client');
const { PromptBuilder } = require('./promptBuilder');
const { ResponseParser } = require('./responseParser');
const { DecisionCache } = require('./cache');
const { RequestBudget } = require('./budget');
const { isAdult } = require('../simulation/development');

// These actions represent a consequential exchange within an established story.
// Routine greetings, movement and personal needs are handled locally.
const STORY_ACTIONS = {
  love_triangle: ['flirt','confess','confront','comfort','apologize'],
  forbidden_friendship: ['confess','confront','apologize','forgive'],
  rivalry: ['argue','confront','apologize','forgive'],
  grudge_match: ['argue','confront','apologize','forgive'],
  secret_keeper: ['confess','confront','apologize','forgive']
};
const SIGNIFICANT_EVENTS = new Set(['flirt','confess','argue','confront','apologize','forgive']);
const REQUEST_INTERVAL_MINUTES = 12 * 60;

class LLMBatcher {
  constructor(config, world, stats) {
    this.config = config;
    this.world = world;
    this.stats = stats;
    this.maxBatchSize = config.simulation.maxBatchSize;
    this.budget = new RequestBudget();
    this.client = new LLMClient(config, this.budget);
    this.inFlight = false;
    this.cooldownUntil = 0;
    this.promptBuilder = new PromptBuilder();
    this.parser = new ResponseParser();
    this.cache = new DecisionCache();
    this.enabled = !!(process.env.LLM_BASE_URL);
    this.decisionStats = { parsed: 0, reused: 0, applied: 0, rejected: 0, discarded: 0, lastResponse: null, lastBackgroundFailure: null };
  }

  decide(decisions) {
    // Decisions always complete locally. A single background request can populate
    // the existing short-lived cache for a later matching situation.
    const reused = new Set();
    const results = decisions.map(d => {
      const cached = this.cache.take(d.character, this.world);
      if (cached && this.canReuse(d.character, cached)) {
        this.decisionStats.reused++;
        reused.add(d);
        return { character: d.character, ...cached, source: 'llm' };
      }
      if (cached) this.decisionStats.discarded++;
      return { character: d.character, ...this.generateFallback(d.character) };
    });
    const drama = this.promptBuilder.dramaEngine;
    if (!this.enabled || !drama || this.inFlight || Date.now() < this.cooldownUntil || !this.budget.available()) return results;
    const now = drama?.simulationMinute();
    if (drama.lastAIRequestMinute != null && now - drama.lastAIRequestMinute < REQUEST_INTERVAL_MINUTES) return results;
    const meaningful = decisions.filter(d => !reused.has(d)).map(d => {
      const story = this.significantStory(d.character);
      return story ? { ...d, storyId: story.id, storyPhase: story.phase, storyType: story.type } : null;
    }).filter(Boolean);
    if (meaningful.length) {
      const selected = meaningful[0];
      const story = drama.activeStorylines.find(s => s.id === selected.storyId);
      const batch = meaningful.filter(d => d.storyId === selected.storyId && d.storyPhase === selected.storyPhase).slice(0, this.maxBatchSize);
      story.aiRequestedPhases = [...(story.aiRequestedPhases || []), story.phase];
      drama.lastAIRequestMinute = now;
      this.inFlight = true;
      this.processSingleBatch(batch)
        .catch(() => {
          this.decisionStats.lastBackgroundFailure = { type: 'internal_error', at: new Date().toISOString() };
          console.warn('Background AI decision failed; see AI diagnostics in /api/stats');
        })
        .finally(() => { this.inFlight = false; });
    }
    return results;
  }

  significantStory(character) {
    const drama = this.promptBuilder.dramaEngine;
    if (!drama || !character || !isAdult(character) || !this.world.characters?.includes(character)) return null;
    return drama.activeStorylines.find(story => STORY_ACTIONS[story.type] &&
      ['tension_building','climax','resolution'].includes(story.phase) &&
      !(story.aiRequestedPhases || []).includes(story.phase) &&
      story.participants.includes(character.id) &&
      story.events?.some(event => SIGNIFICANT_EVENTS.has(event.type) &&
        story.participants.includes(event.actor) && story.participants.includes(event.target)) &&
      this.world.getCharactersNear(character.pos.x, character.pos.y, 2).some(other =>
        story.participants.includes(other.id) && isAdult(other) && drama.canInteract(character, other)));
  }

  canReuse(character, result) {
    const { type, target } = result.action || {};
    if (result.storyId) {
      const story = this.promptBuilder.dramaEngine?.activeStorylines.find(s => s.id === result.storyId);
      if (!story || story.phase !== result.storyPhase || !story.participants.includes(character.id) ||
          !STORY_ACTIONS[story.type]?.includes(type)) return false;
      const other = this.world.getCharactersNear(character.pos.x, character.pos.y, 2).find(person =>
        person.id === target || person.name?.toLowerCase() === target);
      if (!other || !story.participants.includes(other.id)) return false;
    }
    if (['chat','greet','flirt','argue','gift','confess','comfort','confront','apologize','forgive','gossip'].includes(type)) {
      if (!target) return false;
      return this.world.getCharactersNear(character.pos.x, character.pos.y, 2).some(other =>
        other.id !== character.id && other.activity !== 'sleep' &&
        (other.id === target || other.name?.toLowerCase() === target) &&
        (!(character.inside || other.inside) || (character.inside && other.inside && character.location === other.location)));
    }
    if (type === 'goto') return !!target && !!this.world.buildings?.[target]?.door;
    return !!type;
  }

  noteApplied(accepted) {
    this.decisionStats[accepted ? 'applied' : 'rejected']++;
  }

  status() {
    const budget = this.budget.status();
    let reason = null;
    if (!this.enabled) reason = 'No AI provider configured';
    else if (budget.error) reason = 'AI budget unavailable';
    else if (!budget.limit) reason = 'AI disabled by daily limit';
    else if (!this.budget.available()) reason = 'Daily AI limit reached';
    else if (Date.now() < this.cooldownUntil) reason = 'AI provider cooling down';
    return { ...budget, enabled: this.enabled, cooldownUntil: this.cooldownUntil, fallbackReason: reason,
      model: this.client.model, timeoutMs: this.client.timeout, inFlight: this.inFlight,
      diagnostics: { ...this.client.diagnostics, decisions: { ...this.decisionStats } } };
  }

  async processBatch(decisions) {
    const results = [];

    // Check cache first
    const uncached = [];
    for (const d of decisions) {
      const cached = this.cache.get(d.character, this.world);
      if (cached) {
        results.push({ character: d.character, ...cached });
      } else {
        uncached.push(d);
      }
    }

    if (uncached.length === 0 || !this.enabled) {
      // No LLM available or all cached - use fallback
      for (const d of uncached) {
        const fallback = this.generateFallback(d.character);
        results.push({ character: d.character, ...fallback });
      }
      return results;
    }

    // Split into batches of maxBatchSize
    for (let i = 0; i < uncached.length; i += this.maxBatchSize) {
      const batch = uncached.slice(i, i + this.maxBatchSize);
      const batchResults = await this.processSingleBatch(batch);
      results.push(...batchResults);
    }

    return results;
  }

  async processSingleBatch(decisions) {
    const requestTick = this.world.tick;
    const keys = decisions.map(d => this.cache.getKey(d.character, this.world));
    const prompt = this.promptBuilder.buildBatch(decisions, this.world);
    const response = await this.client.complete(prompt.system, prompt.user);

    if (!response) {
      this.cooldownUntil = Date.now() + 60000;
      // LLM failed - use fallbacks
      return decisions.map(d => ({
        character: d.character,
        ...this.generateFallback(d.character)
      }));
    }

    // Track stats
    this.stats.llmCalls++;
    this.stats.llmTokensIn += response.tokensIn;
    this.stats.llmTokensOut += response.tokensOut;

    if (this.world.tick - requestTick > this.cache.maxAge) {
      this.decisionStats.discarded += decisions.length;
      this.decisionStats.lastResponse = { at: new Date().toISOString(), outcome: 'stale', decisions: 0 };
      return [];
    }

    const parsed = this.parser.parse(response.content, decisions.length);
    this.decisionStats.parsed += parsed.length;
    this.decisionStats.lastResponse = { at: new Date().toISOString(),
      outcome: parsed.length ? 'parsed' : 'unusable', decisions: parsed.length };
    const results = [];

    for (let i = 0; i < decisions.length; i++) {
      const d = decisions[i];
      const p = parsed.find(r => r.index === i);

      if (p) {
        const context = d.storyId ? {storyId:d.storyId,storyPhase:d.storyPhase} : {};
        const result = { action: p.action, say: p.say, think: p.think, emotion: p.emotion, ...context };
        if (!d.storyId || STORY_ACTIONS[d.storyType]?.includes(p.action.type)) {
          this.cache.setKey(keys[i], requestTick, result);
          results.push({ character: d.character, ...result });
        } else {
          this.decisionStats.discarded++;
          results.push({ character: d.character, ...this.generateFallback(d.character) });
        }
      } else {
        results.push({
          character: d.character,
          ...this.generateFallback(d.character)
        });
      }
    }

    return results;
  }

  generateFallback(char) {
    // Enhanced rule-based fallback with dramatic flair
    const hour = this.world.time.hour;
    // At dawn, residents who are at home can begin their morning there.
    if (hour === 6 && char.inside && char.location === char.home) {
      const actions = this.world.time.minute < 40 ? ['eat', 'relax', 'think'] : ['relax', 'think'];
      return { action: { type: actions[Math.floor(Math.random() * actions.length)] }, say: null, think: null, emotion: null };
    }
    const nearby = this.world.getCharactersNear(char.pos.x, char.pos.y, 2)
      .filter(c => c.id !== char.id && c.activity !== 'sleep');

    // Social interaction if someone nearby
    if (nearby.length > 0 && char.needs.social > 5) {
      const target = nearby[Math.floor(Math.random() * nearby.length)];
      const rel = char.relationships[target.id];

      // Dramatic interactions based on relationship
      if (rel) {
        // A flirtatious resident may develop interest after a warm acquaintance;
        // established attraction also creates an opportunity for anyone.
        const warmAcquaintance = char.personality.includes('flirtatious') &&
          rel.affection >= 6 && (rel.interactionCount || 0) >= 3;
        if ((rel.attraction >= 3 || warmAcquaintance) && Math.random() < 0.3) {
          return {
            action: { type: 'flirt', target: target.id },
            say: null,
            think: `Can't stop thinking about ${target.name}...`,
            emotion: 'infatuated'
          };
        }
        // Existing tension or distrust can lead to an argument.
        if ((rel.trust <= 3.5 || rel.affection <= 3.5) && Math.random() < 0.2) {
          return {
            action: { type: 'argue', target: target.id },
            say: null,
            think: `I don't trust ${target.name}`,
            emotion: 'angry'
          };
        }
        // Target is sad: comfort
        if (target.mood === 'sad' && rel.affection > 5 && Math.random() < 0.4) {
          return {
            action: { type: 'comfort', target: target.id },
            say: `Are you okay, ${target.name}?`,
            think: null,
            emotion: 'content'
          };
        }
      }

      // Default: greet or chat
      const socialAction = Math.random() < 0.5 ? 'greet' : 'chat';
      return {
        action: { type: socialAction, target: target.id },
        say: socialAction === 'greet' ? `Hello, ${target.name}!` : null,
        think: null,
        emotion: null
      };
    }

    // Need-based
    if (char.needs.fun > 6) {
      const funActivities = [
        { action: { type: 'goto', target: 'tavern', then: 'drink' } },
        { action: { type: 'goto', target: 'park', then: 'play' } },
        { action: { type: 'wander' }, emotion: 'content' }
      ];
      if (hour >= 19) {
        funActivities.push({ action: { type: 'stargaze' }, emotion: 'content' });
      }
      const choice = funActivities[Math.floor(Math.random() * funActivities.length)];
      return { say: null, think: null, emotion: null, ...choice };
    }

    if (char.needs.social > 7) {
      return { action: { type: 'goto', target: 'tavern', then: 'drink' }, say: null, think: null, emotion: 'lonely' };
    }

    // Daytime activities
    if (hour >= 6 && hour <= 20) {
      const dayActivities = [
        { action: { type: 'wander' } },
        { action: { type: 'explore' } },
        { action: { type: 'goto', target: 'park', then: 'relax' } }
      ];
      const choice = dayActivities[Math.floor(Math.random() * dayActivities.length)];
      return { say: null, think: null, emotion: null, ...choice };
    }

    // Go home at night
    return { action: { type: 'goto', target: char.home, then: 'relax' }, say: null, think: null, emotion: null };
  }
}

module.exports = { LLMBatcher };
