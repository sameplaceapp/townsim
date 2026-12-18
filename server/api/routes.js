const express = require('express');
const router = express.Router();

router.get('/state', (req, res) => {
  const engine = req.app.get('engine');
  res.json(engine.getState());
});

router.get('/characters', (req, res) => {
  const engine = req.app.get('engine');
  const chars = engine.world.characters.map(c => ({...c.toSummary(engine.calendar),partnerId:engine.partnerships.partnerOf(c.id),...engine.marriages.info(c.id),...engine.getHousingSummary(c.id)}));
  res.json(chars);
});

router.get('/family/:id/compatibility/:otherId', (req, res) => {
  const family=req.app.get('engine').family;family.ensureFresh();
  const a=family.person(req.params.id),b=family.person(req.params.otherId);
  if(!a||!b)return res.status(404).json({error:'Character not found'});
  res.json({characters:[a.id,b.id],romanceProhibited:family.prohibited(a,b)});
});

router.get('/family/:id/tree', (req, res) => {
  const {group='core',offset='0',limit='8',revision}=req.query;
  if(typeof group!=='string'||typeof offset!=='string'||!/^\d+$/.test(offset)||typeof limit!=='string'||!/^\d+$/.test(limit)||(revision!==undefined&&(typeof revision!=='string'||!/^\d+:\d+:\d+:[a-f0-9]{12}$/.test(revision))))return res.status(400).json({error:'Invalid family tree page'});
  try {
    const result=req.app.get('engine').family.treePage(req.params.id,group,Number(offset),Number(limit));
    if(!result)return res.status(404).json({error:'Character not found'});
    if(revision!==undefined&&revision!==result.revision)return res.status(409).json({error:'Family records changed; refresh the tree'});
    res.json(result);
  } catch(err){if(err instanceof TypeError)return res.status(400).json({error:'Invalid family tree page'});throw err;}
});

router.get('/family/:id', (req, res) => {
  const data=req.app.get('engine').family.connections(req.params.id);
  if(!data)return res.status(404).json({error:'Character not found'});
  res.json(data);
});

router.get('/character/:id', (req, res) => {
  const engine = req.app.get('engine');
  const char = engine.world.characters.find(c => c.id === req.params.id);
  if (!char) {
    const deceased=engine.world.deceased?.find(c=>c.id===req.params.id);
    if(!deceased)return res.status(404).json({ error: 'Character not found' });
    const milestones=engine.history.query({entity:deceased.id,kind:'character',order:'desc',limit:20}).events;
    return res.json({...deceased,age:deceased.ageAtDeath,birthday:deceased.birthDate?.dayOfYear,spouseId:deceased.spouseAtDeath,partnerId:deceased.partnerAtDeath,householdResidenceId:deceased.home,maritalStatus:deceased.maritalStatusAtDeath||'never_married',
      residenceOwner:engine.propertyOwnership.displayFor(deceased.home),ownedProperties:engine.propertyOwnership.ownedBy(deceased.id),milestones});
  }
  res.json({...char.toDetail(engine.calendar),partnerId:engine.partnerships.partnerOf(char.id),...engine.marriages.info(char.id),...engine.getHousingSummary(char.id),household:engine.households.info(char.id)});
});

router.get('/households/:id', (req, res) => {
  const household=req.app.get('engine').households.records.get(req.params.id);
  if(!household)return res.status(404).json({error:'Household not found'});
  res.json(household);
});

router.get('/building/:id/households', (req, res) => {
  const engine=req.app.get('engine'), building=engine.world.buildings[req.params.id];
  if(!building)return res.status(404).json({error:'Building not found'});
  res.json({buildingId:req.params.id,households:[...engine.households.records.values()].filter(h=>h.status==='active'&&h.residenceId===req.params.id)});
});

router.get('/building/:id/ownership', (req, res) => {
  const {limit}=req.query;
  if(limit!==undefined&&(typeof limit!=='string'||!/^\d+$/.test(limit)||Number(limit)<1||Number(limit)>100)){
    return res.status(400).json({error:'Invalid ownership history limit'});
  }
  const ownership=req.app.get('engine').propertyOwnership.info(req.params.id,limit===undefined?undefined:Number(limit));
  if(!ownership)return res.status(404).json({error:'Building not found'});
  res.json(ownership);
});

router.get('/reproduction-status', (req, res) => {
  const system=req.app.get('engine').reproduction;
  res.json({pending:system.pending.map(p=>({...p})),deferred:{...system.deferred},config:{...system.config}});
});

router.get('/log', (req, res) => {
  const engine = req.app.get('engine');
  res.json(engine.world.activityLog);
});

router.post('/welcome-back', (req, res) => {
  const engine = req.app.get('engine');
  engine.sync();
  const current = engine.getVisitMarker();
  const previous = req.body?.previous;
  if (previous == null || previous.worldId !== current.worldId) return res.json({ mode:'first', marker:current });
  const t = previous.time;
  if (!t || !Number.isSafeInteger(t.day) || t.day < 1 || !Number.isInteger(t.hour) || t.hour < 0 || t.hour > 23 ||
      !Number.isInteger(t.minute) || t.minute < 0 || t.minute > 59 ||
      !(previous.lastEventId === null || (typeof previous.lastEventId === 'string' && previous.lastEventId.length <= 128))) {
    return res.status(400).json({ error:'Invalid visit marker' });
  }
  const minutes = time => ((time.day - 1) * 24 + time.hour) * 60 + time.minute;
  const elapsed = minutes(current.time) - minutes(t);
  const history = engine.history.since(previous.lastEventId);
  if (elapsed < 0 || history === null) return res.json({ mode:'first', marker:current });
  res.json({ mode:'return', marker:current, elapsedMinutes:elapsed, count:history.count, events:history.events });
});

router.get('/history', (req, res) => {
  const { type, entity, kind, limit = '50', offset = '0', order, before, fromDay, toDay } = req.query;
  if (typeof limit !== 'string' || !/^\d+$/.test(limit) ||
      typeof offset !== 'string' || !/^\d+$/.test(offset) ||
      [before, fromDay, toDay].some(v => v !== undefined && (typeof v !== 'string' || !/^\d+$/.test(v)))) {
    return res.status(400).json({ error: 'Invalid history query' });
  }
  try {
    res.json(req.app.get('engine').history.query({ type, entity, kind, limit: Number(limit), offset: Number(offset),
      order, before: before === undefined ? undefined : Number(before),
      fromDay: fromDay === undefined ? undefined : Number(fromDay), toDay: toDay === undefined ? undefined : Number(toDay) }));
  } catch (err) {
    if (err instanceof TypeError) return res.status(400).json({ error: 'Invalid history query' });
    throw err;
  }
});

router.get('/town-statistics', (req, res) => {
  const {beforeDay, limit = '50'} = req.query;
  if (typeof limit !== 'string' || !/^\d+$/.test(limit) ||
      (beforeDay !== undefined && (typeof beforeDay !== 'string' || !/^\d+$/.test(beforeDay)))) {
    return res.status(400).json({error:'Invalid statistics query'});
  }
  const engine = req.app.get('engine');
  engine.sync();
  try {
    const population = engine.townStatistics.page({limit:Number(limit), beforeDay:beforeDay === undefined ? undefined : Number(beforeDay)});
    res.json({time:{...engine.world.time}, population:engine.world.characters.length,
      buildings:Object.keys(engine.world.buildings).length,
      housing:engine.households.housingDemand(),
      historyCount:engine.history.count(), eventCounts:engine.history.countsByType(),
      resources:engine.inventories.totals(), production:engine.production.summary(), foodEconomy:engine.foodEconomy.summary(), ...population});
  } catch (err) {
    if (err instanceof TypeError) return res.status(400).json({error:'Invalid statistics query'});
    throw err;
  }
});

router.get('/config', (req, res) => {
  const engine = req.app.get('engine');
  const cfg = { ...engine.config };
  if (cfg.llm) {
    cfg.llm = { ...cfg.llm, apiKey: '***' };
  }
  res.json(cfg);
});

router.post('/speed', (req, res) => {
  const engine = req.app.get('engine');
  const { speed } = req.body;
  if (![0, 1, 2, 5].includes(speed)) {
    return res.status(400).json({ error: 'Speed must be 0, 1, 2, or 5' });
  }
  engine.setSpeed(speed);
  res.json({ speed });
});

router.post('/pause', (req, res) => {
  const engine = req.app.get('engine');
  engine.togglePause();
  res.json({ paused: engine.paused });
});

router.get('/stats', (req, res) => {
  const engine = req.app.get('engine');
  res.json(engine.getStats());
});

router.get('/drama', (req, res) => {
  const engine = req.app.get('engine');
  res.json({
    townMood: engine.dramaEngine.townMood,
    activeStorylines: engine.dramaEngine.activeStorylines,
    gossipNetwork: engine.dramaEngine.gossipNetwork,
    characterDrama: engine.dramaEngine.characterDrama
  });
});

module.exports = router;
