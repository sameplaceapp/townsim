// A bounded view over the server's authoritative family index.
class FamilyTree {
  constructor({onProfile,onHistory,onOpen}) {
    this.onProfile=onProfile;this.onHistory=onHistory;this.onOpen=onOpen;
    this.panel=document.getElementById('family-panel');this.content=document.getElementById('family-content');
    this.status=document.getElementById('family-status');this.back=document.getElementById('family-back');
    this.stack=[];this.generation=0;
    document.getElementById('family-close').addEventListener('click',()=>this.close());
    document.getElementById('family-refresh').addEventListener('click',()=>this.focus(this.id,false));
    this.back.addEventListener('click',()=>{const id=this.stack.pop();if(id)this.focus(id,false);});
    this.panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation();this.close();}});
  }
  open(id){if(this.onOpen)this.onOpen();this.stack=[];this.panel.hidden=false;this.focus(id,false);}
  close(restoreFocus=true){this.panel.hidden=true;this.generation++;this.controller?.abort();if(restoreFocus)document.getElementById('detail-family')?.focus();}
  element(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
  label(type){return ({parent:'Parent',grandparent:'Grandparent',child:'Child',grandchild:'Grandchild',sibling:'Sibling',full_sibling:'Full sibling',half_sibling:'Half-sibling',spouse:'Spouse',former_spouse:'Former spouse',aunt_uncle:'Aunt / uncle',niece_nephew:'Niece / nephew',first_cousin:'First cousin',step_parent:'Step-parent',step_child:'Stepchild',step_sibling:'Step-sibling'})[type]||type.replace(/_/g,' ');}
  card(person,focused=false){
    const card=this.element('div',`family-card${person.status==='deceased'?' family-deceased':''}${focused?' family-focused':''}`);
    card.dataset.personId=person.id;card.dataset.relation=person.relation||'focus';
    const select=this.element('button','family-person');select.type='button';select.disabled=focused||person.status==='unknown';
    const avatar=this.element('span','family-avatar',person.name?person.name[0]:'?');
    if(/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(person.color||''))avatar.style.backgroundColor=person.color;
    const text=this.element('span','family-person-text');text.append(this.element('strong','',person.name||person.id));
    const detail=person.status==='unknown'?'Record unavailable':`${person.status==='deceased'?'Deceased':'Living'}${Number.isSafeInteger(person.age)?` · ${person.status==='deceased'?'age at death':'age'} ${person.age}`:''}`;
    text.append(this.element('span','family-person-meta',detail));
    if(focused&&Number.isSafeInteger(person.birthDate?.year)&&Number.isSafeInteger(person.birthDate?.dayOfYear))text.append(this.element('span','family-person-meta',`Born Year ${person.birthDate.year} · day ${person.birthDate.dayOfYear}`));
    if(focused&&Number.isSafeInteger(person.diedAt?.day))text.append(this.element('span','family-person-meta',`Died Day ${person.diedAt.day}`));
    if(focused)text.append(this.element('span','family-relation','Focused resident'));
    else {let relation=this.label(person.relation);if(person.marriageStatus)relation+=` · ${person.marriageStatus}`;text.append(this.element('span','family-relation',relation));}
    select.append(avatar,text);if(!select.disabled)select.addEventListener('click',()=>this.focus(person.id,true));card.append(select);
    if(person.status!=='unknown'){
      const profile=this.element('button','family-profile','Profile ↗');profile.type='button';profile.setAttribute('aria-label',`Open ${person.name||person.id}'s profile`);
      profile.addEventListener('click',()=>{this.close(false);this.onProfile(person.id);});card.append(profile);
    }
    return card;
  }
  section(id,title,collapsed){
    const section=this.element('section','family-generation');section.dataset.group=id;
    const head=this.element('div','family-section-head');head.append(this.element('h3','',title));
    const load=this.element('button','family-expand',`Show ${title.toLowerCase()}`);load.type='button';load.hidden=!collapsed;load.disabled=true;
    const list=this.element('div','family-cards');const empty=this.element('p','family-empty');empty.hidden=true;
    const more=this.element('button','family-more','Show more');more.type='button';more.hidden=true;
    head.append(load);section.append(head,list,empty,more);
    const state={section,load,list,empty,more,next:null,loading:false};
    load.addEventListener('click',()=>this.loadGroup(id,0));more.addEventListener('click',()=>this.loadGroup(id,state.next));
    this.sections[id]=state;return section;
  }
  async focus(id,push){
    if(!id)return;if(push&&this.id&&this.id!==id)this.stack.push(this.id);
    this.id=id;const generation=++this.generation;this.controller?.abort();this.controller=new AbortController();
    this.back.disabled=!this.stack.length;this.status.textContent='Opening the family archive…';this.content.replaceChildren();this.sections={};
    this.content.append(this.section('grandparents','Grandparents',true),this.section('parents','Parents',false),this.section('siblings','Siblings',false));
    this.focusBox=this.element('div','family-focus-box');this.content.append(this.focusBox,this.section('spouses','Spouses · marriage',false),this.section('children','Children',false),this.section('grandchildren','Grandchildren',true),this.section('other','Other relatives',true));
    this.events=this.element('section','family-events');this.events.append(this.element('h3','','From the chronicle'));
    this.eventList=this.element('ul','family-event-list');this.events.append(this.eventList);
    const history=this.element('button','family-history','Open full history');history.type='button';history.addEventListener('click',()=>{this.close(false);this.onHistory(this.id);});this.events.append(history);this.content.append(this.events);
    try {
      const response=await fetch(`/api/family/${encodeURIComponent(id)}/tree?group=core&limit=8`,{signal:this.controller.signal});
      if(!response.ok)throw new Error('Unable to open this family tree.');const data=await response.json();if(generation!==this.generation)return;
      this.revision=data.revision;this.focusBox.replaceChildren(this.card(data.subject,true));for(const [group,page] of Object.entries(data.groups))this.renderPage(group,page,true);
      for(const section of Object.values(this.sections))section.load.disabled=false;
      this.status.textContent='Select a relative to explore their branch. Refresh for current records.';
      this.loadEvents(id,generation);
    }catch(error){if(generation===this.generation&&error.name!=='AbortError')this.status.textContent='Unable to open this family tree. Try Refresh.';}
  }
  renderPage(group,page,reset){
    const state=this.sections[group];if(!state)return;if(reset)state.list.replaceChildren();
    for(const person of page.items)state.list.append(this.card(person));
    state.empty.hidden=state.list.childElementCount>0;state.empty.textContent='No known records.';
    state.load.hidden=true;state.next=page.nextOffset;state.more.hidden=page.nextOffset===null;
  }
  async loadGroup(group,offset){
    const state=this.sections[group];if(!state||state.loading||offset===null)return;
    const generation=this.generation,id=this.id;state.loading=true;state.load.disabled=true;state.more.disabled=true;
    try {
      const params=new URLSearchParams({group,offset:String(offset),limit:'8',revision:this.revision});
      const response=await fetch(`/api/family/${encodeURIComponent(id)}/tree?${params}`,{signal:this.controller.signal});
      if(response.status===409)throw new Error('Family records changed. Select Refresh.');
      if(!response.ok)throw new Error('Unable to load relatives. Please try again.');const data=await response.json();if(generation!==this.generation)return;
      this.renderPage(group,data.groups[group],offset===0);this.status.textContent='Select a relative to explore their branch. Refresh for current records.';
    }catch(error){if(generation===this.generation&&error.name!=='AbortError')this.status.textContent=error.message||'Unable to load relatives. Please try again.';}
    finally {if(generation===this.generation){state.loading=false;state.load.disabled=false;state.more.disabled=false;}}
  }
  async loadEvents(id,generation){
    const params=new URLSearchParams({entity:id,kind:'character',order:'desc',limit:'5'});
    try {
      const response=await fetch(`/api/history?${params}`,{signal:this.controller.signal});if(!response.ok)throw new Error('Unavailable');
      const data=await response.json();if(generation!==this.generation)return;
      this.eventList.replaceChildren(...data.events.map(event=>this.element('li','',`Day ${event.time.day} · ${event.description}`)));
      if(!data.events.length)this.eventList.append(this.element('li','','No recorded events yet.'));
    }catch(error){if(generation===this.generation&&error.name!=='AbortError')this.eventList.replaceChildren(this.element('li','','History unavailable.'));
    }
  }
}
