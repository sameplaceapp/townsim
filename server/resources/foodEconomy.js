const {DEFAULT_OWNER}=require('./inventories');
const PANTRY='village:pantry';
class FoodEconomy {
  constructor(world,inventories,history,config,saved){
    this.world=world;this.inventories=inventories;this.history=history;
    this.portionsPerUnit=saved?.portionsPerUnit ?? config?.portionsPerUnit ?? 48;
    this.transferBatch=config?.transferBatch ?? 4;
    if(!Number.isSafeInteger(this.portionsPerUnit)||this.portionsPerUnit<1||this.portionsPerUnit>10000||!Number.isSafeInteger(this.transferBatch)||this.transferBatch<1||this.transferBatch>12)throw new Error('Invalid food economy configuration');
    if(!inventories.toJSON().inventories.some(row=>row.ownerId===PANTRY)){
      if(saved!==undefined)throw new Error('Missing food pantry inventory');
      inventories.create(PANTRY,12);
    }
    this.portions=0;this.daily={day:world.time.day,served:0,unmet:0,transferred:0,opened:0};this.shortageDays=0;this.shortageActive=false;
    if(saved===undefined)return;
    if(!saved||saved.version!==1||!Number.isSafeInteger(saved.portionsPerUnit)||!Number.isSafeInteger(saved.portions)||saved.portions<0||saved.portions>=this.portionsPerUnit||
       !saved.daily||!Number.isSafeInteger(saved.daily.day)||saved.daily.day<1||saved.daily.day>world.time.day||
       ['served','unmet','transferred','opened'].some(key=>!Number.isSafeInteger(saved.daily[key])||saved.daily[key]<0)||
       !Number.isSafeInteger(saved.shortageDays)||saved.shortageDays<0||typeof saved.shortageActive!=='boolean')throw new Error('Invalid food economy state');
    this.portions=saved.portions;this.daily={...saved.daily};this.shortageDays=saved.shortageDays;this.shortageActive=saved.shortageActive;
  }
  canServe(){
    if(this.portions>0||this.inventories.available(PANTRY,'food'))return true;
    const pantry=this.inventories.get(PANTRY);
    return pantry.used<pantry.capacity&&this.inventories.available(DEFAULT_OWNER,'food');
  }
  prepare(characters){
    for(const char of characters){
      if(char.activity!=='eat'||char.path?.length||!Number.isSafeInteger(char.activityData?.ticksRemaining)||char.activityData.ticksRemaining<=0||char.activityData.foodStatus)continue;
      if(!this.portions){
        if(!this.inventories.available(PANTRY,'food')){
          const warehouse=this.inventories.get(DEFAULT_OWNER),pantry=this.inventories.get(PANTRY);
          const amount=Math.min(this.transferBatch,warehouse.quantities.food||0,pantry.capacity-pantry.used);
          if(amount>0&&this.inventories.transfer(DEFAULT_OWNER,PANTRY,'food',amount))this.daily.transferred+=amount;
        }
        if(this.inventories.remove(PANTRY,'food',1)){this.portions=this.portionsPerUnit;this.daily.opened++;}
      }
      if(this.portions>0){this.portions--;this.daily.served++;char.activityData.foodStatus='served';}
      else {this.daily.unmet++;char.activityData.foodStatus='unavailable';}
    }
  }
  dayStarted(day){
    if(day<=this.daily.day)return;
    const d=this.daily,short=d.served+d.unmet>=3&&d.unmet*2>=d.served+d.unmet;
    this.shortageDays=short?this.shortageDays+1:0;
    if(!this.shortageActive&&this.shortageDays>=3){
      this.history.record({id:`food:shortage:${day}`,type:'community_event',description:'The village experienced a sustained food shortage',entities:[],metadata:{milestone:'food_shortage',days:this.shortageDays}});this.shortageActive=true;
    }else if(this.shortageActive&&!short&&d.served>=3&&d.unmet*4<d.served+d.unmet){
      this.history.record({id:`food:recovery:${day}`,type:'community_event',description:'The village recovered from a food shortage',entities:[],metadata:{milestone:'food_recovery'}});this.shortageActive=false;
    }
    this.daily={day,served:0,unmet:0,transferred:0,opened:0};
  }
  summary(){const available=this.canServe();const reason=available?null:(this.inventories.available(DEFAULT_OWNER,'food')?'pantry_full':'no_food');return {day:this.daily.day,served:this.daily.served,unmet:this.daily.unmet,transferredUnits:this.daily.transferred,openedUnits:this.daily.opened,availablePortions:this.portions,portionsPerUnit:this.portionsPerUnit,shortage:this.shortageActive||!available,shortageReason:reason,shortageDays:this.shortageDays};}
  toJSON(){return {version:1,portionsPerUnit:this.portionsPerUnit,portions:this.portions,daily:{...this.daily},shortageDays:this.shortageDays,shortageActive:this.shortageActive};}
}
module.exports={FoodEconomy,PANTRY};
