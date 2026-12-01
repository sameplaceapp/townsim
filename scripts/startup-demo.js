// Disposable, in-memory new world for inspecting the first snapshot.
const express=require('express'),http=require('http'),path=require('path');
const {SimulationEngine}=require('../server/simulation/engine');
const {setupWebSocket}=require('../server/api/websocket');
const config=require('../config/default.json');
process.env.LLM_DAILY_LIMIT='0';delete process.env.LLM_API_KEY_FILE;
const app=express(),server=http.createServer(app),wss=setupWebSocket(server);
const engine=new SimulationEngine(config,wss,()=>performance.now(),{load:()=>null,saveRaw:()=>{}});
app.use(express.json());app.use(express.static(path.join(__dirname,'../public')));
app.set('engine',engine);app.use('/api',require('../server/api/routes'));
wss.on('connection',ws=>ws.send(JSON.stringify({type:'snapshot',...engine.getState()})));
engine.start();engine.setSpeed(0);
server.listen(3017,'127.0.0.1',()=>console.log('Disposable new world paused at http://127.0.0.1:3017'));
const shutdown=()=>{engine.stop();wss.clients.forEach(ws=>ws.terminate());wss.close();server.close();};
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
