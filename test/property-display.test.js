const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('resident profile shows residence owner and owned property and navigates to the owner',()=>{
 const listeners={},owner={dataset:{personId:'bob'},addEventListener(type,fn){listeners.owner=fn}};
 const document={getElementById:()=>({addEventListener(){}})};
 const source=fs.readFileSync(require.resolve('../public/js/ui.js'),'utf8');const UI=vm.runInNewContext(`${source}\nUI`,{document});
 const ui=Object.create(UI.prototype);ui.selectedCharId='alice';ui.followingCharId=null;ui.buildings={alice_house:{name:"Alice's House"}};
 ui.charDetailEl={style:{},innerHTML:'',querySelectorAll:()=>[owner]};let selected=null;ui.onDirectorySelect=id=>{selected=id};
 const char={id:'alice',name:'Alice',job:'baker',color:'#fff',needs:{},activity:'idle',activityData:{},householdId:'h1',householdResidenceId:'alice_house',residenceOwner:{type:'individual',id:'bob',name:'Bob <owner>'},ownedProperties:[{id:'bakery',name:'The Bakery'}]};
 ui.updateCharacterPanel([char],1);
 assert.match(ui.charDetailEl.innerHTML,/Residence owner/);assert.match(ui.charDetailEl.innerHTML,/Bob &lt;owner&gt;/);assert.match(ui.charDetailEl.innerHTML,/The Bakery/);
 listeners.owner();assert.equal(selected,'bob');
});
