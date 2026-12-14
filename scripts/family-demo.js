// A disposable fixture; inspect derived family links without starting a server.
const fs=require('fs'),path=require('path');
const {SimulationEngine}=require('../server/simulation/engine');
const {StateManager}=require('../server/persistence/stateManager');
const {populateFamily}=require('../test/fixtures/family-fixture');
const config=require('../config/default.json');
const [mode,file,id='grace']=process.argv.slice(2);
if(!['create','inspect','serve'].includes(mode)||!file||!path.isAbsolute(file)){console.error('Usage: node scripts/family-demo.js create|inspect|serve /absolute/path/to/fixture.json [resident-id]');process.exit(1);}
if(mode==='create'&&(fs.existsSync(file)||fs.existsSync(file+'.bak'))){console.error('Fixture exists; refusing to overwrite');process.exit(1);}
if(mode!=='create'&&!fs.existsSync(file)){console.error('Fixture does not exist');process.exit(1);}
process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const engine=new SimulationEngine(config,null,()=>performance.now(),new StateManager(file));
if(mode==='create'){populateFamily(engine);engine.save();console.log('Created isolated three-generation family fixture.');}
if(mode==='serve'){
 const express=require('express'),http=require('http'),{setupWebSocket}=require('../server/api/websocket');
 const app=express(),server=http.createServer(app),wss=setupWebSocket(server);engine.wss=wss;
 app.use(express.json());app.use(express.static(path.join(__dirname,'../public')));app.set('engine',engine);app.use('/api',require('../server/api/routes'));
 wss.on('connection',ws=>ws.send(JSON.stringify({type:'snapshot',...engine.getState()})));engine.start();
 server.listen(3017,'127.0.0.1',()=>console.log('Fixture running at http://127.0.0.1:3017.'));
 const shutdown=()=>{engine.stop();engine.save();wss.clients.forEach(ws=>ws.terminate());wss.close();server.close();};
 process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
}else{
const result=engine.family.connections(id);
if(!result){console.error('Resident not found');process.exitCode=1;}else {
 console.log(`${result.name} (${result.id}, ${result.status})`);
 for(const r of result.relationships)console.log(`${r.type}: ${r.name||r.id} (${r.id}, ${r.status}; ${r.lineage}${r.marriageStatus?', '+r.marriageStatus:''}; romance prohibited: ${r.romanceProhibited})`);
}
}
