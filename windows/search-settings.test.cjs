'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {test}=require('node:test');
const settings=require('./search-settings.cjs');
test('Search configuration changes apply to the next request and stay within one provider',t=>{
 const original=process.env.GENUI_DATA_DIR;
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'quartz-test-'));
 process.env.GENUI_DATA_DIR=dir;
 t.after(()=>{
  if(original===undefined)delete process.env.GENUI_DATA_DIR;else process.env.GENUI_DATA_DIR=original;
  for(const file of fs.readdirSync(dir))if(/^search-[a-f0-9]{64}\.json$/.test(file))fs.unlinkSync(path.join(dir,file));
  fs.rmdirSync(dir);
 });
 const a='https://aihub.dog',b='https://aihub.top',c='https://gateway.example/prefix';
 const route='/v1beta/models/gemini-3.1-flash-lite:generateContent';
 const body=Buffer.from(JSON.stringify({tools:[{googleSearch:{}}],generationConfig:{thinkingConfig:{thinkingBudget:-1}}}));
 const run=()=>settings.apply(a,route,body);
 assert.deepEqual(settings.read(a),{model:'gemini-4-hydrogen',level:'low'});
 assert.match(run().route,/hydrogen:/);
 assert.equal(JSON.parse(run().body).generationConfig.thinkingConfig.thinkingLevel,'LOW');
 settings.write(a,{model:'gemini-4-neon',level:'high'});
 assert.match(run().route,/neon:/);
 assert.deepEqual(JSON.parse(run().body).generationConfig.thinkingConfig,{thinkingLevel:'HIGH'});
 assert.equal(settings.read(b).level,'low');
 assert.deepEqual(settings.apply(c,route,body),{route,body});
 settings.write(a,{model:'gemini-helium',level:''});
 assert.equal(run().route,'/v1beta/models/gemini-helium:generateContent');
 assert.ok(!JSON.parse(run().body).generationConfig);
 settings.write(a,{model:'gemini-helium',level:'low'});
 assert.equal(JSON.parse(run().body).generationConfig.thinkingConfig.thinkingLevel,'LOW');
 settings.write(a,{model:'my.model',level:''});
 assert.match(run().route,/my\.model:/);
 assert.ok(!JSON.parse(run().body).generationConfig);
 for(const id of ['../bad','a:method','example?key=x','https://invalid.test','two words']){
  assert.throws(()=>settings.write(a,{model:id,level:'low'}));
 }
 assert.throws(()=>settings.write(a,{model:'gemini-4-neon',level:'xhigh'}));
 const ordinary=Buffer.from('{"tools":[{"functionDeclarations":[]}]}');
 assert.equal(settings.apply(a,route,ordinary).body,ordinary);
 assert.equal(settings.apply(a,route.replace('3.1-flash-lite','4-neon'),body).body,body);
 assert.equal(settings.apply(a,route.replace('generateContent','countTokens'),body).body,body);
 settings.write(a,{model:'',level:''});
 assert.deepEqual(run(),{route,body});
});
