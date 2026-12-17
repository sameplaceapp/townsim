// Resource amounts are whole, safe integers. All mutations are synchronous,
// so a transfer validates both sides before either inventory is changed.
const RESOURCES = Object.freeze({
  food: Object.freeze({id:'food', name:'Food'}),
  wood: Object.freeze({id:'wood', name:'Wood'}),
  stone: Object.freeze({id:'stone', name:'Stone'})
});
const DEFAULT_OWNER = 'village:willowbrook';
const DEFAULT_CAPACITY = 1000;
const validOwner = id => typeof id === 'string' && /^[a-z][a-z0-9_-]*:[a-zA-Z0-9._-]+$/.test(id) && id.length <= 160;
const quantity = n => Number.isSafeInteger(n) && n > 0;

class Inventories {
  #items = new Map();
  #transactions = new Set();
  constructor(world, saved) {
    this.world = world;
    if (saved === undefined) { this.create(DEFAULT_OWNER, DEFAULT_CAPACITY); return; }
    if (!saved || saved.version !== 1 || !Array.isArray(saved.inventories) || !Array.isArray(saved.transactions)) throw new Error('Invalid inventory state');
    for (const row of saved.inventories) {
      this.create(row?.ownerId, row?.capacity);
      if (!row.quantities || typeof row.quantities !== 'object' || Array.isArray(row.quantities)) throw new Error('Invalid inventory quantities');
      for (const [id, amount] of Object.entries(row.quantities)) {
        if (!Object.hasOwn(RESOURCES,id) || !Number.isSafeInteger(amount) || amount < 0) throw new Error('Invalid inventory quantity');
        if (amount && !this.add(row.ownerId,id,amount)) throw new Error('Invalid inventory capacity or total');
      }
    }
    if (!this.#items.has(DEFAULT_OWNER)) throw new Error('Missing village inventory');
    for (const id of saved.transactions) {
      if (!this.#validTransaction(id) || this.#transactions.has(id)) throw new Error('Invalid inventory transaction');
      this.#transactions.add(id);
    }
  }
  #validTransaction(id) { return typeof id === 'string' && id.length > 0 && id.length <= 200; }
  #checkTransaction(id) { if (id !== undefined && !this.#validTransaction(id)) throw new TypeError('Invalid transaction ID'); return id === undefined || !this.#transactions.has(id); }
  #commit(id) { if (id !== undefined) this.#transactions.add(id); }
  #get(ownerId) { const item=this.#items.get(ownerId); if (!item) throw new Error('Unknown inventory owner'); return item; }
  #resource(id) { if (!Object.hasOwn(RESOURCES,id)) throw new TypeError('Unknown resource'); }
  #amount(n) { if (!quantity(n)) throw new TypeError('Invalid resource quantity'); }
  #used(item) { return Object.values(item.quantities).reduce((sum,n)=>sum+n,0); }
  create(ownerId, capacity) {
    if (!validOwner(ownerId) || !Number.isSafeInteger(capacity) || capacity < 0 || this.#items.has(ownerId)) throw new TypeError('Invalid or duplicate inventory');
    if (ownerId.startsWith('building:') && !Object.hasOwn(this.world.buildings, ownerId.slice(9))) throw new TypeError('Unknown inventory building');
    this.#items.set(ownerId,{ownerId,capacity,quantities:{}});
  }
  get(ownerId) { const item=this.#get(ownerId); return {ownerId:item.ownerId,capacity:item.capacity,used:this.#used(item),quantities:{...item.quantities}}; }
  available(ownerId, id, amount=1) { this.#resource(id);this.#amount(amount);return (this.#get(ownerId).quantities[id] || 0) >= amount; }
  hasCapacity(ownerId, amount) { this.#amount(amount);const item=this.#get(ownerId);return amount <= item.capacity-this.#used(item); }
  add(ownerId,id,amount,transactionId) {
    this.#resource(id);this.#amount(amount);const item=this.#get(ownerId);
    if (!this.#checkTransaction(transactionId) || amount > item.capacity-this.#used(item) || !Number.isSafeInteger(this.total(id)+amount)) return false;
    item.quantities[id]=(item.quantities[id]||0)+amount;this.#commit(transactionId);return true;
  }
  remove(ownerId,id,amount,transactionId) {
    this.#resource(id);this.#amount(amount);const item=this.#get(ownerId);
    if (!this.#checkTransaction(transactionId) || (item.quantities[id]||0)<amount) return false;
    item.quantities[id]-=amount;this.#commit(transactionId);return true;
  }
  transfer(from,to,id,amount,transactionId) {
    this.#resource(id);this.#amount(amount);const source=this.#get(from),destination=this.#get(to);
    if (from===to) throw new TypeError('Inventory transfer requires different owners');
    if (!this.#checkTransaction(transactionId) || (source.quantities[id]||0)<amount || amount>destination.capacity-this.#used(destination)) return false;
    source.quantities[id]-=amount;destination.quantities[id]=(destination.quantities[id]||0)+amount;
    this.#commit(transactionId);return true;
  }
  total(id) { this.#resource(id);let result=0;for(const item of this.#items.values())result+=item.quantities[id]||0;return result; }
  totals() { return Object.values(RESOURCES).map(resource=>({...resource,quantity:this.total(resource.id)})); }
  toJSON() { return {version:1,inventories:[...this.#items.values()].map(item=>({ownerId:item.ownerId,capacity:item.capacity,quantities:{...item.quantities}})),transactions:[...this.#transactions]}; }
}
module.exports={Inventories,RESOURCES,DEFAULT_OWNER,DEFAULT_CAPACITY};
