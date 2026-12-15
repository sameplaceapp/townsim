const SYSTEM_PROMPT = `Town life sim. This is a significant existing storyline involving the characters named in the query. Suggest a fitting response to that situation only. Do not choose everyday movement, greetings, meals, work or routine conversation.
For each [Q], return only [A<n>]ACT:<action>,<target>|SAY:<speech max 15w>|THINK:<thought max 10w>|EMO:<emotion>. No explanations.
ACT and the target are required. Choose the target from the named participants in the existing storyline.
Actions: flirt,confess,argue,confront,comfort,apologize,forgive
EMO values: happy,sad,angry,anxious,hopeful,jealous,guilty,proud,lonely,infatuated,grateful,bitter,excited,content,fearful
Relationships use affection, trust and attraction on a scale from 0 to 10.
Keep each response grounded in the existing relationship and storyline. Do not invent events.
Stay in character. Consider personality, needs, relationships, time of day, drama context.`;

const PHASE_ABBR = {
  dawn: 'dw',
  morning: 'mr',
  afternoon: 'af',
  evening: 'ev',
  night: 'nt'
};

const REL_TAG_ABBR = {
  best_friend: 'bf',
  close_friend: 'cf',
  friend: 'fr',
  acquaintance: 'aq',
  tense: 'tn',
  hostile: 'hs',
  colleague: 'cl',
  supplier: 'sp',
  trade_partner: 'tp',
  neighbor: 'nb',
  crush: 'cr',
  lover: 'lv',
  flirtatious: 'fl'
};

class PromptBuilder {
  constructor() {
    this.dramaEngine = null; // Set externally
  }

  buildBatch(decisions, world) {
    const queries = decisions.map((d, i) => {
      const story = this.dramaEngine?.activeStorylines.find(s => s.id === d.storyId);
      if (!story) return this.buildQuery(i + 1, d.character, world, d.reason);
      const people = story.participants.map(id => world.characters.find(c => c.id === id)).filter(Boolean);
      const relationships = people.filter(person => person.id !== d.character.id).map(person => {
        const rel = d.character.relationships[person.id];
        return rel ? `${person.name}(affection ${rel.affection},trust ${rel.trust},attraction ${rel.attraction})` : person.name;
      });
      const event = [...story.events].reverse().find(e => e.actor && e.target);
      const name = id => people.find(person => person.id === id)?.name || id;
      const recent = event ? `${name(event.actor)} ${event.type} ${name(event.target)}` : 'none';
      return `[Q${i + 1}]${d.character.name}|traits:${(d.character.personality || []).join(',')}|story:${story.type}(${story.phase})|participants:${people.map(person=>person.name).join(',')}|relationships:${relationships.join(',')}|recent:${recent}`;
    });
    return {
      system: SYSTEM_PROMPT,
      user: queries.join('\n')
    };
  }

  buildQuery(index, char, world, reason) {
    const parts = [];

    // Name, job, traits
    parts.push(`${char.name.toLowerCase()},${char.job},${char.personalityAbbr}`);

    // Needs
    parts.push(char.getNeedsCompressed());

    // Location
    parts.push(char.location || 'outdoors');

    // Nearby characters with multi-dimensional relationships
    const nearby = world.getCharactersNear(char.pos.x, char.pos.y, 3)
      .filter(c => c.id !== char.id && c.activity !== 'sleep');
    if (nearby.length > 0) {
      const nearStr = nearby.map(n => {
        const rel = char.relationships[n.id];
        if (rel) {
          const tagAbbr = REL_TAG_ABBR[rel.tag] || rel.tag.slice(0, 2);
          // Include key relationship dimensions
          const aff = Math.round(rel.affection || rel.level || 5);
          const att = Math.round(rel.attraction || 0);
          if (att > 2) {
            return `${n.name.toLowerCase()}(${tagAbbr},aff${aff},att${att})`;
          }
          return `${n.name.toLowerCase()}(${tagAbbr}${aff})`;
        }
        return n.name.toLowerCase();
      }).join(',');
      parts.push(`near:${nearStr}`);
    } else {
      parts.push('near:none');
    }

    // Time phase
    parts.push(PHASE_ABBR[world.phase] || world.phase);

    // Recent memory (last 5)
    const mem = char.recentMemory.slice(-5);
    if (mem.length > 0) {
      parts.push(`mem:${mem.join(',')}`);
    } else {
      parts.push('mem:none');
    }

    // Schedule
    const nextSched = this.getNextSchedule(char, world.time.hour);
    parts.push(`sched:${nextSched || 'free'}`);

    // Drama context from drama engine
    if (this.dramaEngine) {
      const dramaContext = this.dramaEngine.getDramaContext(char);
      if (dramaContext) {
        parts.push(`drama:${dramaContext}`);
      }
    }

    // Mood/emotion if present
    if (char.mood) {
      parts.push(`mood:${char.mood}`);
    }

    return `[Q${index}]${parts.join('|')}`;
  }

  getNextSchedule(char, currentHour) {
    const hours = Object.keys(char.schedule).map(Number).sort((a, b) => a - b);
    for (const h of hours) {
      if (h > currentHour) {
        return `${char.schedule[h]}@${h}`;
      }
    }
    return null;
  }

  getSystemPrompt() {
    return SYSTEM_PROMPT;
  }
}

module.exports = { PromptBuilder };
