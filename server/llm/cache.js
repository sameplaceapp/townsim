class DecisionCache {
  constructor() {
    this.cache = new Map();
    // Two simulated hours, still subject to exact context matching. This gives
    // a slow provider up to two real minutes at 5x before answers expire.
    this.maxAge = 12;
    this.maxSize = 200;
  }

  getKey(char, world) {
    const nearbyIds = world.getCharactersNear(char.pos.x, char.pos.y, 2)
      .filter(c => c.id !== char.id)
      .map(c => c.id)
      .sort()
      .join(',');

    // Round needs to nearest 2 for cache matching
    const h = Math.round(char.needs.hunger / 2) * 2;
    const e = Math.round(char.needs.energy / 2) * 2;
    const s = Math.round(char.needs.social / 2) * 2;

    const mood = char.mood || 'none';
    // The immediate fallback changes activity while the request is in flight.
    // Match the surrounding situation, rather than that transient activity.
    return `${char.id}|${char.inside ? 'in' : 'out'}|${char.location || 'out'}|${nearbyIds}|${h},${e},${s}|${world.phase}|${mood}`;
  }

  take(char, world) {
    const key = this.getKey(char, world);
    const result = this.get(char, world);
    if (result) this.cache.delete(key);
    return result;
  }

  get(char, world) {
    const key = this.getKey(char, world);
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (world.tick - entry.tick > this.maxAge) {
      this.cache.delete(key);
      return null;
    }
    return entry.result;
  }

  set(char, world, result) {
    this.setKey(this.getKey(char, world), world.tick, result);
  }

  setKey(key, tick, result) {
    if (this.cache.size >= this.maxSize) {
      // Remove oldest entries
      const entries = [...this.cache.entries()];
      entries.sort((a, b) => a[1].tick - b[1].tick);
      for (let i = 0; i < 50; i++) {
        this.cache.delete(entries[i][0]);
      }
    }

    this.cache.set(key, { result, tick });
  }
}

module.exports = { DecisionCache };
