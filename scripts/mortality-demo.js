// Disposable localhost fixture. SIGUSR1 advances to an elderly resident's birthday.
const fs=require('fs'),path=require('path');
const {StateManager}=require('../server/persistence/stateManager');
const {SimulationEngine}=require('../server/simulation/engine');
const {Character}=require('../server/simulation/character');
const base=require('../config/default.json');
const config={...base,mortality:{minAge:65,baseAnnualChance:1,annualIncrease:0,maxAnnualChance:1},reproduction:{...base.reproduction,dailyChance:0}};
const [mode,file]=process.argv.slice(2);
if(!['create','serve'].includes(mode)||!file||!path.isAbsolute(file)){console.error('Usage: node scripts/mortality-demo.js create|serve /absolute/path/to/fixture.json');process.exit(1);}
if(mode==='create'&&(fs.existsSync(file)||fs.existsSync(file+'.bak'))){console.error('Fixture exists; refusing to overwrite');process.exit(1);}
if(mode==='serve'&&!fs.existsSync(file)){console.error('Fixture does not exist');process.exit(1);}
process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const engine=new SimulationEngine(config,null,()=>performance.now(),new StateManager(file));
if(mode==='create'){
 const [a,b]=engine.world.characters;a.birthDate={year:-79,dayOfYear:2};b.birthDate={year:-25,dayOfYear:1};
 const ha=engine.households.byMember.get(a.id),hb=engine.households.byMember.get(b.id);
 hb.status='merged';hb.endedAt={...engine.world.time};hb.mergedInto=ha.id;ha.members.push(b.id);engine.households.byMember.set(b.id,ha);b.home=ha.residenceId;
 const p={id:'demo-partnership',partners:[a.id,b.id],startedDay:1};engine.partnerships.active.set(p.id,p);for(const id of p.partners)engine.partnerships.byCharacter.set(id,p);
 const marriage={id:'demo-marriage',partnershipId:p.id,spouses:[a.id,b.id],status:'married',marriedAt:{...engine.world.time},marriageEventId:'demo:marriage',separations:[]};
 engine.history.record({id:marriage.marriageEventId,type:'marriage',description:'A marriage began',entities:marriage.spouses.map(id=>({kind:'character',id})),metadata:{marriageId:marriage.id}});
 engine.marriages.records.push(marriage);for(const id of p.partners)engine.marriages.current.set(id,marriage);
 const home=engine.world.buildings[a.home],child=new Character({id:'child:mortality-demo',name:'Robin',job:'dependent',personality:['quiet'],home:a.home,birthDate:{year:1,dayOfYear:1}},{x:home.door[0],y:home.door[1]});
 child.lifecycle='infant';child.parentIds=[a.id,b.id];child.workplace=null;child.schedule={};child.inside=true;child.location=a.home;child.activity='sleep';
 engine.world.characters.push(child);ha.members.push(child.id);engine.households.byMember.set(child.id,ha);
 engine.save();console.log('Created elderly Alice, spouse Bob, and their dependent Robin.');
}else{
 const express=require('express'),http=require('http'),{setupWebSocket}=require('../server/api/websocket');
 const app=express(),server=http.createServer(app),wss=setupWebSocket(server);engine.wss=wss;
 app.use(express.json());app.use(express.static(path.join(__dirname,'../public')));app.set('engine',engine);app.use('/api',require('../server/api/routes'));
 wss.on('connection',ws=>ws.send(JSON.stringify({type:'snapshot',...engine.getState()})));
 engine.start();engine.setSpeed(0);server.listen(3017,'127.0.0.1',()=>console.log('Fixture running at http://127.0.0.1:3017 (paused).'));
 process.on('SIGUSR1',()=>{
  const completed=engine.world.time.day;engine.townStatistics.observe(completed,engine.world.characters.length);
  engine.world.time={day:completed+1,hour:0,minute:0};engine.calendar.dayStarted(engine.world.time.day);
  engine.save();engine.broadcastState();console.log(`Day ${engine.world.time.day}: ${engine.world.characters.length} living, ${engine.world.deceased.length} deceased.`);
 });
 const shutdown=()=>{engine.stop();engine.save();wss.clients.forEach(ws=>ws.terminate());wss.close();server.close();};
 process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
}
