const { createHash } = require('node:crypto');

const priority = new Map([
  ['child', 1], ['grandchild', 2], ['parent', 3],
  ['full_sibling', 4], ['half_sibling', 4], ['sibling', 4]
]);
const types = new Set(priority.keys());

function chooseHeir(family, death) {
  family.ensureFresh();
  // Widowhood has already ended the marriage. Use the spouse recorded at death.
  const spouse = family.person(death.metadata.spouseId);
  if (spouse && !spouse.deceased) return { id: spouse.id, type: 'spouse' };

  const { relationships } = family.connections(death.metadata.characterId, {
    types, includeCompatibility: false
  });
  const eligible = relationships.filter(r => r.status === 'living' && r.lineage === 'biological');
  eligible.sort((a, b) => {
    const left = family.person(a.id).birthDate, right = family.person(b.id).birthDate;
    return priority.get(a.type) - priority.get(b.type) ||
      left.year - right.year || left.dayOfYear - right.dayOfYear ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return eligible[0] || null;
}

function inheritanceId(deathEventId, buildingId) {
  const key = createHash('sha256').update(JSON.stringify([deathEventId, buildingId])).digest('hex');
  return `inheritance:${key}`;
}

function matchesDeath(event, death) {
  const { from, to, relationship, buildingId, milestone } = event.metadata;
  if (milestone !== 'inheritance' || death?.type !== 'death' || from?.type !== 'individual' ||
      from.id !== death.metadata.characterId || event.id !== inheritanceId(death.id, buildingId)) return false;
  // Check the recorded relationship without selecting a new heir from today's population.
  if (to?.type === 'community') return relationship === 'community';
  if (to?.type !== 'individual') return false;
  return relationship === 'spouse' ? to.id === death.metadata.spouseId : types.has(relationship);
}

module.exports = { chooseHeir, inheritanceId, matchesDeath };
