const { isAdult } = require('./development');
const { ageOnDate } = require('./aging');

// A read-only plan shared by the daily move pass and Town Statistics. Keep
// current occupancy separate from the space needed for confirmed pregnancies.
function planHousing(households) {
  const { world, records, partnerships } = households;
  const homes = new Map();
  let totalCapacity = 0;
  for (const id of Object.keys(world.buildings)) {
    if (!households.isResidence(id)) continue;
    const capacity = households.capacity(id);
    homes.set(id, { id, capacity, groups: [], occupants: 0 });
    totalCapacity += capacity;
  }

  const expecting = new Set(households.pendingBirths().map(p => p.gestationalParent));
  const people = new Map(world.characters.map(c => [c.id, c]));
  const requests = [];
  let eligibleIndependentAdults = 0, unhousedHouseholds = 0, unhousedResidents = 0;
  for (const row of records.values()) {
    if (row.status !== 'active') continue;
    const home = homes.get(row.residenceId);
    const members = row.members.map(id => people.get(id)).filter(Boolean);
    if (!members.length) continue;
    const caregivers = new Set(members.filter(c => !isAdult(c))
      .flatMap(c => [c.caregiverId, ...(c.parentIds || [])]));
    const independent = [];
    for (const person of members) {
      // Living with a parent is an opportunity for independence, not a request.
      if (isAdult(person) && person.parentIds?.some(id => row.members.includes(id)) &&
          !partnerships.partnerOf(person.id) && !caregivers.has(person.id) && !expecting.has(person.id)) {
        eligibleIndependentAdults++;
        if (ageOnDate(person.birthDate, households.calendar.current()) > households.adultAge) independent.push(person.id);
      }
    }

    let size = members.length + members.filter(c => expecting.has(c.id)).length;
    const split = row.cohabitation;
    const separating = !!split && members.length > 1 &&
      !partnerships.active.get(split.partnershipId)?.partners.every(id => row.members.includes(id));
    if (separating) {
      const required = expecting.has(split.moverId) ? 2 : 1;
      requests.push({ row, size: required, reason: 'separation', preferred: split.previousResidenceId, moverId:split.moverId });
      size -= required;
    }
    if (!home) {
      unhousedHouseholds++;
      unhousedResidents += members.length;
      requests.push({ row, size, reason: 'unhoused', afterSplit:separating });
    } else {
      home.occupants += members.length;
      home.groups.push({ row, size, independent, afterSplit:separating });
    }
  }

  let occupiedCapacity = 0, excessResidents = 0, overcrowdedHouseholds = 0;
  const vacancies = [];
  for (const home of homes.values()) {
    if (!home.occupants && home.capacity > 0) vacancies.push(home);
    occupiedCapacity += Math.min(home.capacity, home.occupants);
    if (home.occupants > home.capacity) {
      excessResidents += home.occupants - home.capacity;
      overcrowdedHouseholds += home.groups.length;
    }
    // Legacy saves can have several households at one address. Count every
    // resident, but only request moves until the remaining groups fit.
    let excess = home.groups.reduce((sum, g) => sum + g.size, 0) - home.capacity;
    if (excess <= 0) continue;
    const groups = [...home.groups].sort((a,b) => a.size - b.size);
    while (excess > 0) {
      const index = groups.findIndex(g => g.size >= excess);
      const [group] = groups.splice(index, 1); // largest if no single move suffices
      requests.push({ ...group, reason: home.occupants > home.capacity ? 'overcrowded' : 'expected_birth' });
      excess -= group.size;
    }
  }

  const vacantResidences = vacancies.length;
  const { moves, capacityTargets } = matchVacancies(homes, vacancies, requests);
  return {
    moves,
    summary: {
      totalCapacity, occupiedCapacity, excessResidents, vacantResidences,
      unhousedHouseholds, unhousedResidents, overcrowdedHouseholds, eligibleIndependentAdults,
      pendingBirths: expecting.size, plannedMoves: moves.length, surplusUnits: vacancies.length,
      needsHousing: capacityTargets.length > 0, additionalUnits: capacityTargets.length, capacityTargets,
      priority: moves.length ? 'reuse' : capacityTargets.length ? 'build' : 'none'
    }
  };
}

// Larger groups take the smallest suitable vacancy first. A move can free
// the old home for a smaller household in the same pass.
function matchVacancies(homes, vacancies, requests) {
  const moves = [], capacityTargets = [], futureVacancies = [];
  const byCapacity = (a,b) => a.capacity - b.capacity || a.id.localeCompare(b.id);
  vacancies.sort(byCapacity);
  // Process a pending split before considering a move for the remaining
  // residents, so the departing partner cannot be offered their current home.
  requests.sort((a,b) => Number(!!a.afterSplit) - Number(!!b.afterSplit) ||
    b.size - a.size || a.row.lastMoveDay - b.row.lastMoveDay || a.row.id.localeCompare(b.row.id));
  for (const request of requests) {
    let index = vacancies.findIndex(v => v.id === request.preferred && v.capacity >= request.size);
    if (index < 0) index = vacancies.findIndex(v => v.capacity >= request.size);
    const source = homes.get(request.row.residenceId);
    const releasesHome = source && !request.moverId && source.groups.length === 1 && source.capacity > 0;
    // Prefer keeping the family together. Only consider a smaller vacancy
    // when one established adult leaving would fully relieve overcrowding.
    if (index < 0 && vacancies.length && !request.afterSplit && request.reason === 'overcrowded' &&
        source.groups.length === 1 && request.size === source.capacity + 1 &&
        request.size === request.row.members.length && request.independent.length) {
      moves.push({row:request.row, moverId:request.independent.sort()[0],
        destination:vacancies.shift().id, reason:'independence'});
      continue;
    }
    if (index < 0) {
      // A larger replacement can also free a smaller home. Count its reuse
      // in the estimate only, never as an address available for a real move.
      const future = futureVacancies.findIndex(v => v.capacity >= request.size);
      if (future < 0) capacityTargets.push(request.size);
      else futureVacancies.splice(future, 1);
      if (releasesHome) {
        futureVacancies.push(source);
        futureVacancies.sort(byCapacity);
      }
      continue;
    }
    const [destination] = vacancies.splice(index, 1);
    moves.push({ ...request, destination: destination.id });
    if (releasesHome) {
      vacancies.push(source);
      vacancies.sort(byCapacity);
    }
  }
  return { moves, capacityTargets };
}

module.exports = { planHousing };
