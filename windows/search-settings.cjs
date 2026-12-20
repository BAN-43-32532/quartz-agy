'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function directory(){
 return process.env.GENUI_DATA_DIR || path.join(process.env.LOCALAPPDATA,'AgyDesk','QuartzWeb');
}
function fileFor(address){
 const id=crypto.createHash('sha256').update(address).digest('hex');
 return path.join(directory(),'search-'+id+'.json');
}
function defaults(address){
 const host=new URL(address).hostname.toLowerCase();
 if(host==='aihub.top'||host==='aihub.dog')return {model:'gemini-4-hydrogen',level:'low'};
 return {model:'',level:''};
}
function validate(data){
 if(!data||typeof data.model!=='string'||typeof data.level!=='string')return null;
 const {model,level}=data;
 if(!model)return level===''?{model,level}:null;
 if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,126}$/.test(model))return null;
 const allowed=model==='gemini-4-hydrogen'?['low','medium','high','xhigh']:
     model==='gemini-4-neon'?['low','high']:['minimal','low','medium','high','xhigh'];
 return level===''||allowed.includes(level)?{model,level}:null;
}
function read(address){
 const file=fileFor(address);
 try{
  const data=validate(JSON.parse(fs.readFileSync(file,'utf8')));
  if(!data)throw Error('Invalid search settings');
  return data;
 }catch(err){if(err.code==='ENOENT')return defaults(address);throw err}
}
function write(address,settings){
 const valid=validate(settings);
 if(!valid)throw Error('Invalid search settings');
 const file=fileFor(address);
 const tmp=file+'.'+crypto.randomUUID()+'.tmp';
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(tmp,JSON.stringify(valid),{flag:'wx',mode:0o600});
 try{fs.renameSync(tmp,file)}catch(err){try{fs.unlinkSync(tmp)}catch{}throw err}
 return valid;
}
function apply(address,route,body){
 if(!/^\/v1beta\/models\/gemini-3\.1-flash-lite:(?:generateContent|streamGenerateContent)$/.test(route))return {route,body};
 const data=JSON.parse(body);
 if(!Array.isArray(data.tools)||!data.tools.some(t=>t?.googleSearch||t?.google_search))return {route,body};
 const {model,level}=read(address);
 if(!model)return {route,body};
 route=route.replace('/gemini-3.1-flash-lite:', '/'+model+':');
 const config=data.generationConfig??data.generation_config??{};
 const thinking=config.thinkingConfig??config.thinking_config??{};
 delete thinking.thinkingBudget;
 delete thinking.thinking_budget;
 delete thinking.thinking_level;
 delete thinking.thinkingLevel;
 if(level)thinking.thinkingLevel=level.toUpperCase();
 delete config.thinking_config;
 if(Object.keys(thinking).length)config.thinkingConfig=thinking;
 else delete config.thinkingConfig;
 delete data.generation_config;
 if(Object.keys(config).length)data.generationConfig=config;
 else delete data.generationConfig;
 return {route,body:Buffer.from(JSON.stringify(data))};
}
module.exports={read,write,validate,apply};
