const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');

test('town statistics display authoritative resource totals and refresh them',async()=>{
 const elements=new Map();
 function element(){return {children:[],textContent:'',hidden:false,disabled:false,addEventListener(){},setAttribute(){},focus(){},replaceChildren(...items){this.children=items},append(item){this.children.push(item)}};}
 const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id)},createElement:element};
 let food=8;
 const context={document,AbortController,URLSearchParams,fetch:async()=>({ok:true,json:async()=>({time:{day:2,hour:9,minute:0},population:12,buildings:4,historyCount:0,eventCounts:{},observations:[],nextBeforeDay:null,resources:[{id:'food',name:'Food',quantity:food},{id:'wood',name:'Wood',quantity:2},{id:'stone',name:'Stone',quantity:0}],production:{byJob:{farmer:{resource:'food',quantity:3}}},foodEconomy:{availablePortions:5,served:7,unmet:1,transferredUnits:2,shortage:true}})})};
 const source=fs.readFileSync(require.resolve('../public/js/town-statistics.js'),'utf8');
 const Panel=vm.runInNewContext(`${source}\nTownStatisticsPanel`,context);const panel=new Panel();
 await panel.load(null);const list=document.getElementById('town-stats-resources');
 assert.deepEqual(list.children.map(item=>item.textContent),['Food: 8','Wood: 2','Stone: 0']);
 food=7;await panel.load(null);assert.equal(list.children[0].textContent,'Food: 7');
 assert.equal(document.getElementById('town-stats-production').textContent,"Today's production — farmer: 3 food");
 assert.match(document.getElementById('town-stats-food').textContent,/7 meals served.*1 unavailable.*shortage/);
});
