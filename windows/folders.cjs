'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {fileURLToPath}=require('node:url');
module.exports=function folders(home,work) {
  const dirs=new Map();
  let db;
  try {
    const {DatabaseSync}=require('node:sqlite');
    db=new DatabaseSync(path.join(home,'.gemini','antigravity','conversation_summaries.db'),{readOnly:true,timeout:500});
    for(const {workspace_uris:raw} of db.prepare("SELECT workspace_uris FROM conversation_summaries WHERE coalesce(parent_conversation_id,'')='' ORDER BY last_modified_time DESC").iterate()){
      if(!raw)continue;
      const str=typeof raw==='string'?raw:Buffer.from(raw).toString('utf8');
      for(const s of str.match(/file:\/\/\/[^\s\x00-\x1f"\]\[]+/g)||[]){
        try{
          const dir=path.normalize(fileURLToPath(s));
          if(!/^[A-Za-z]:\\.+/.test(dir) || !fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory())continue;
          const cwd=dir.replace(/\\+$/,'');
          if(!dirs.has(cwd.toLowerCase()))dirs.set(cwd.toLowerCase(),cwd);
        }catch{}
      }
    }
  }catch{}finally{db?.close()}
  if(!dirs.has(work.toLowerCase()))dirs.set(work.toLowerCase(),work);
  return [...dirs.values()].map(cwd=>({
    cwd,name:cwd,id:'agy-'+crypto.createHash('sha256').update(cwd).digest('hex').slice(0,20),collapsed:false
  }));
};
