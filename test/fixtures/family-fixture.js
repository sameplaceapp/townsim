const {Character}=require('../../server/simulation/character');
// Construct an isolated three-generation world with historical marriages and a death.
function populateFamily(engine){
 const byId=id=>engine.world.characters.find(c=>c.id===id);
 const ages={alice:80,bob:79,carol:50,dave:50,emma:50,frank:75,henry:50,leo:50,kate:50,grace:25,ivy:25,jack:25};
 for(const [id,age] of Object.entries(ages))byId(id).birthDate={year:1-age,dayOfYear:1};
 byId('carol').parentIds=['alice','bob'];byId('dave').parentIds=['alice','bob'];byId('emma').parentIds=['alice','frank'];
 byId('grace').parentIds=['carol','henry'];byId('ivy').parentIds=['dave','kate'];byId('jack').parentIds=['carol','leo'];
 function addCharacter(id,name,parentIds,birthDate,homeId,lifecycle){
  const home=engine.world.buildings[homeId];const c=new Character({id,name,job:lifecycle==='infant'?'dependent':'unassigned',personality:['quiet'],home:homeId,birthDate},{x:home.door[0],y:home.door[1]});
  c.parentIds=parentIds;c.lifecycle=lifecycle;c.workplace=null;c.schedule={};c.location=homeId;c.inside=true;c.activity=lifecycle==='infant'?'sleep':'idle';engine.world.characters.push(c);engine.households.syncPopulation();return c;
 }
 addCharacter('mia','Mia',['leo','unknown:parent'],{year:-24,dayOfYear:1},byId('leo').home,'adult');
 addCharacter('theo','Theo',['henry','unknown:parent2'],{year:-19,dayOfYear:1},byId('henry').home,'adult');
 const stamp=(day,hour=0)=>{engine.world.time={day,hour,minute:0};return {...engine.world.time};};
 const record=(id,type,description,spouses,metadata)=>engine.history.record({id,type,description,entities:spouses.map(id=>({kind:'character',id})),metadata});
 const spouses=['carol','henry'];
 const first={id:'fixture-marriage-1',partnershipId:'fixture-partnership-1',spouses,status:'divorced',marriedAt:stamp(1,6),marriageEventId:'fixture:marriage:1',separations:[]};
 record(first.marriageEventId,'marriage','A marriage began',spouses,{marriageId:first.id});
 const separation={at:stamp(2),eventId:'fixture:separation:1'};record(separation.eventId,'separation','A married couple separated',spouses,{marriageId:first.id});first.separations.push(separation);
 first.divorcedAt=stamp(3);first.divorceEventId='fixture:divorce:1';record(first.divorceEventId,'divorce','A marriage ended in divorce',spouses,{marriageId:first.id});
 engine.marriages.records.push(first);for(const id of spouses)engine.marriages.past.set(id,[first]);
 stamp(4);addCharacter('nora','Nora',['henry','unknown:other'],{year:1,dayOfYear:4},byId('henry').home,'infant');
 record('fixture:birth:nora','birth','Nora was born',['nora','henry'],{childId:'nora',parentIds:['henry','unknown:other']});
 const second={id:'fixture-marriage-2',partnershipId:'fixture-partnership-2',spouses:['carol','leo'],status:'married',marriedAt:stamp(4,12),marriageEventId:'fixture:marriage:2',separations:[]};
 record(second.marriageEventId,'marriage','A remarriage began',second.spouses,{marriageId:second.id});
 const p={id:second.partnershipId,partners:[...second.spouses],startedDay:3};engine.partnerships.active.set(p.id,p);for(const id of p.partners){engine.partnerships.byCharacter.set(id,p);engine.marriages.current.set(id,second);}engine.marriages.records.push(second);
 stamp(5);engine.mortality.die(byId('alice'),80);engine.family.rebuild();
 return engine;
}
module.exports={populateFamily};
