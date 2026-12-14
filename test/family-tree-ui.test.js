const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../public/js/family-tree.js'),'utf8');
function element(){return {hidden:false,disabled:false,textContent:'',children:[],dataset:{},style:{},listeners:{},
 addEventListener(name,fn){this.listeners[name]=fn;},setAttribute(){},append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
 get childElementCount(){return this.children.length;},focus(){}};}
function fixture(){
 const elements={},calls=[],events=[];
 const document={getElementById(id){return elements[id]||=(element());},createElement:()=>element()};
 const person=(id,status='living')=>({id,name:id,status,age:20,color:'#abcdef'});
 const page=(items=[])=>({items,nextOffset:null});
 const fetch=async url=>{calls.push(url);const parsed=new URL(url,'http://localhost');
  if(parsed.pathname==='/api/history')return {ok:true,json:async()=>({events:[{time:{day:5},description:'A recorded event'}]})};
  const group=parsed.searchParams.get('group');
  if(group==='core')return {ok:true,json:async()=>({subject:person('focus'),revision:'2:0:0:abcdef123456',groups:{parents:page([{...person('parent'),relation:'parent'}]),siblings:page(),spouses:page(),children:{items:[{...person('child'),relation:'child'}],nextOffset:8}}})};
  if(group==='children')return {ok:true,json:async()=>({groups:{children:page([{...person('older-child'),relation:'child'}])}})};
  if(group==='grandparents')return {ok:true,json:async()=>({groups:{grandparents:page([{...person('ancestor','deceased'),relation:'grandparent'}])}})};
  return {ok:false,status:409};
 };
 const FamilyTree=vm.runInNewContext(`${source}\nFamilyTree`,{document,fetch,URLSearchParams,AbortController,Number});
 const tree=new FamilyTree({onProfile:id=>events.push(['profile',id]),onHistory:id=>events.push(['history',id]),onOpen:()=>events.push(['open'])});
 return {tree,calls,events,elements};
}
test('family archive loads close relatives first and expands bounded pages only on request',async()=>{
 const f=fixture();f.tree.open('focus');await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.elements['family-panel'].hidden,false);assert.equal(f.calls.filter(u=>u.includes('/api/family/')).length,1);
 assert.ok(f.calls.some(u=>u.includes('group=core')));assert.equal(f.tree.sections.parents.list.childElementCount,1);
 assert.equal(f.tree.sections.grandparents.list.childElementCount,0);assert.equal(f.tree.sections.children.more.hidden,false);
 await f.tree.loadGroup('grandparents',0);assert.equal(f.tree.sections.grandparents.list.childElementCount,1);
 await f.tree.loadGroup('children',8);assert.equal(f.tree.sections.children.list.childElementCount,2);assert.equal(f.tree.sections.children.more.hidden,true);
 assert.ok(f.calls.some(u=>u.includes('revision=2%3A0%3A0%3Aabcdef123456')));
 const card=f.tree.sections.grandparents.list.children[0];card.children[1].listeners.click();
 assert.deepEqual(f.events.at(-1),['profile','ancestor']);assert.equal(f.elements['family-panel'].hidden,true);
});
test('changed family data prompts refresh rather than mixing pages',async()=>{
 const f=fixture();f.tree.open('focus');await new Promise(resolve=>setImmediate(resolve));
 await f.tree.loadGroup('other',0);assert.equal(f.elements['family-status'].textContent,'Family records changed. Select Refresh.');
 assert.equal(f.tree.sections.other.load.hidden,false);assert.equal(f.tree.sections.other.load.disabled,false);
});

test('history navigation uses the currently focused resident',async()=>{
 const f=fixture();f.tree.open('focus');await new Promise(resolve=>setImmediate(resolve));
 f.tree.events.children[2].listeners.click();assert.deepEqual(f.events.at(-1),['history','focus']);assert.equal(f.elements['family-panel'].hidden,true);
});
