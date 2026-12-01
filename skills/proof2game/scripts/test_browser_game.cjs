const {test}=require('node:test');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
globalThis.location=new URL('https://example.test/games/paper/');
const moduleURL=pathToFileURL(path.resolve(__dirname,'../assets/game-runtime/browser-engine.mjs'));
class MemoryStorage{
  data=new Map();getItem(k){return this.data.get(k)??null;}setItem(k,v){this.data.set(k,String(v));}removeItem(k){this.data.delete(k);}
}
const game=()=>({schema:1,id:'synthetic',snapshot_digest:'synthetic',model:'deepseek-flash',reasoning_effort:'medium',project_type:'unpublished',references:[],snapshot_files:{'snapshot/main.tex':'fixture'},manuscript:{files:['snapshot/main.tex']},levels:[{id:'result',type:'statement',paired:'proof',parent:null,text:'A synthetic statement',source_file:'snapshot/main.tex'},{id:'proof',type:'proof',paired:'result',parent:'result',text:'Synthetic proof',source_file:'snapshot/main.tex'}],chinese:{files:['translation/zh/main.tex'],levels:{result:{title:'结论',text:'合成结论'},proof:{title:'证明',text:'合成证明'}}}});
function fixtureGame(){const value=game();value.snapshot_files['translation/zh/main.tex']='fixture';return value;}
const none={kind:'none',scope:'partial',description:'',quote:'',level_id:null};
const main=math=>[{kind:'main',math}];
const answer=(extra={})=>({board:main(String.raw`\(x^2\geq0\)`),message:'A short explanation.',step_goal:'I understand this passage',predicted_question:'Which assumption matters here?',phase:'step',understanding:none,...extra});
function tutorReply(fields) {
  return Response.json({choices:[{finish_reason:'stop', message:{content:JSON.stringify(answer(fields))}}]});
}
function finalResponse(content) {
  return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
}
function promptText(body) {
  const content=body.messages[0].content;
  return typeof content==='string' ? content : content[0].text;
}
async function setup(options={}){
 const {createBrowserGame}=await import(moduleURL);const storage=options.storage||new MemoryStorage();const calls=[];
 const tutorFetch = options.fetcher || (async (url, init) => {
   calls.push({url,options:init});
   const result=answer();
   if (promptText(JSON.parse(init.body)).startsWith('Respond to')) {
     delete result.board;
     delete result.phase;
     delete result.step_goal;
     delete result.predicted_question;
   }
   return finalResponse(JSON.stringify(result));
 });
 const verificationCalls = [];
 const fetcher = async (url, init) => {
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   const body = JSON.parse(init.body);
   if (body.messages[0].content !== 'Reply with OK.') return tutorFetch(url,init);
   verificationCalls.push({url,init});
   const response = await options.verify?.(init);
   return response || Response.json({choices:[{message:{content:'OK'}}]});
 };
 const engine=createBrowserGame(options.game||fixtureGame(),[{file:'snapshot/main.tex',text:'Synthetic source'}],{storage,fetcher,onMissingKey:options.onMissingKey});
 if(options.authenticated!==false){
   if (engine.connection().providers.deepseek.state==='missing') engine.setKey('deepseek','synthetic-key-never-a-real-credential');
   await engine.verifyKey('deepseek');
 }
 async function act(action,extras={}){const value=await engine.request('/api/game');return engine.request('/api/action',{action,level_id:'result',mode:'guide',expected_revision:value.progress.revision,request_id:crypto.randomUUID(),...extras});}
 return {engine,storage,calls,verificationCalls,act};
}
test('opening a numbered theorem scopes its lesson even when the next convention shares the number',async()=>{
  const value=fixtureGame();
  delete value.chinese;
  const [result,proof]=value.levels;
  value.levels=[
    {id:'previous',type:'statement',title:'Previous result',text:'Prerequisite identity',paired:'previous-proof',parent:null},
    {...result,kind:'Theorem',title:'A synthetic theorem',statement_number:'1.3',structural_path:'1.2',parent:'previous',text:String.raw`Apply \ref{ms:previous}.`},
    {id:'later',type:'convention',title:'Convention',structural_path:'1.3',owner:result.id,parent:null,text:'Future convention'},
    proof,
    {id:'previous-proof',type:'proof',title:'Proof of the previous result',text:'Earlier proof',paired:'previous',parent:'previous'},
  ];
  value.internal_references={'ms:previous':{level_id:'previous'}};
  const f=await setup({game:value});
  const prompt=()=>promptText(JSON.parse(f.calls.at(-1).options.body));
  const context=()=>JSON.parse(prompt().split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
  await f.act('start',{level_id:'previous'});
  await f.act('understand_all',{level_id:'previous'});
  await f.act('prefetch');
  const resultState=await f.act('start');
  assert.equal(f.calls.length,2);
  assert.equal(resultState.progress.levels.result.messages.length,1);
  assert.equal(resultState.progress.levels.later,undefined);
  assert.match(prompt(),/Only context\.level identifies the active level/);
  assert.equal(context().level.id,'result');
  assert.equal(context().level.statement_number,'1.3');
  assert.equal(context().level.structural_path,'1.2');
  assert.deepEqual(context().supporting_levels.map(({id,text})=>[id,text]),[['previous','Prerequisite identity']]);
  assert.deepEqual(context().manuscript,[]);
  assert.equal(context().other_level_conversations,undefined);
  assert(!prompt().includes('Future convention'));
  await f.act('message',{message:'Where is this used?'});
  assert.equal(context().manuscript[0].text,'Synthetic source');
  assert(context().other_level_conversations.previous);
});

test('anonymous map and prefetch require neither key nor network',async()=>{
 let prompts=0;const f=await setup({authenticated:false,onMissingKey:()=>prompts++});
 assert.equal((await f.engine.request('/api/game')).level_status.result,'open');await f.act('prefetch');assert.equal(f.calls.length,0);assert.equal(prompts,0);
 await assert.rejects(f.act('start'),/API key/);assert.equal(prompts,1);assert.equal((await f.engine.request('/api/game')).progress.revision,0);
});
test('key goes only to official API; exports, payloads and manual saves exclude it',async()=>{
 const f=await setup(); await f.act('start');
 assert.equal(f.calls[0].url,'https://api.deepseek.com/chat/completions');assert.equal(f.calls[0].options.redirect,'error');assert.equal(f.calls[0].options.credentials,'omit');
 assert.equal(f.calls[0].options.headers.Authorization,'Bearer synthetic-key-never-a-real-credential');
 assert.equal(JSON.parse(f.calls[0].options.body).model,'deepseek-flash');assert.equal(JSON.parse(f.calls[0].options.body).reasoning_effort,'medium');
 await f.act('save_create');const save=await f.engine.request('/api/save/export');assert(!JSON.stringify(save).includes('synthetic-key'));assert(!JSON.stringify(await f.engine.request('/api/game')).includes('synthetic-key'));
 const restored=await setup({storage:f.storage});assert.equal((await restored.engine.request('/api/game')).progress.levels.result.messages.length,1);
 restored.engine.setKey('deepseek','');assert.equal(restored.engine.connection().providers.deepseek.state,'missing');assert.equal((await restored.engine.request('/api/game')).progress.levels.result.messages.length,1);
});
test('a single DeepSeek verification unlocks the game and survives reopening',async()=>{
  const storage=new MemoryStorage();
  storage.setItem('proof2game:ai:bailian',JSON.stringify({key:'obsolete-service-key',models:['z-image-turbo']}));
  const wait=Promise.withResolvers();
  const f=await setup({storage,authenticated:false,verify:()=>wait.promise});
  assert.equal(storage.getItem('proof2game:ai:bailian'),null);
  assert.deepEqual(Object.keys(f.engine.connection().providers),['deepseek']);
  f.engine.setKey('deepseek','fixture-tutor-key');
  await assert.rejects(f.act('start'),/API key/i);
  const checks=[f.engine.verifyKey('deepseek'),f.engine.verifyKey('deepseek')];
  assert.equal(f.engine.connection().providers.deepseek.state,'verifying');
  wait.resolve();
  await Promise.all(checks);
  assert.equal(f.engine.connection().authenticated,true);
  assert.equal(f.verificationCalls.length,1);
  const {init}=f.verificationCalls[0];
  assert.equal(init.headers.Authorization,'Bearer fixture-tutor-key');
  assert.equal(init.credentials,'omit');
  assert.equal(init.redirect,'error');
  assert.equal(JSON.parse(init.body).model,'deepseek-flash');

  const restored=await setup({storage});
  assert.equal(restored.verificationCalls.length,0);
  await restored.act('start');
  const exported=await restored.engine.request('/api/save/export');
  assert.doesNotMatch(JSON.stringify(exported),/fixture-tutor-key|obsolete-service-key/);
  restored.engine.setKey('deepseek','replacement-key');
  assert.equal(restored.engine.connection().providers.deepseek.state,'unverified');
  await restored.engine.verifyKey('deepseek');
  assert.equal(restored.verificationCalls.length,1);
  restored.engine.setKey('deepseek','');
  assert.equal(restored.engine.connection().authenticated,false);
});
test('explicit revalidation revokes a previously accepted key on rejection',async()=>{
  let expired=false;
  const f=await setup({verify:()=>expired ? new Response(null,{status:401}) : undefined});
  expired=true;
  await assert.rejects(f.engine.verifyKey('deepseek',{force:true}));
  assert.equal(f.verificationCalls.length,2);
  assert.equal(f.engine.connection().providers.deepseek.state,'invalid_key');
  await assert.rejects(f.act('understand_all'),/API key/i);
});
test('a late verification response cannot approve a replacement or resurrect a cleared key',async()=>{
  for (const replacement of ['another-key','']) {
    const wait = Promise.withResolvers();
    const f = await setup({authenticated:false,verify:()=>wait.promise});
    f.engine.setKey('deepseek','old-key');
    const pending=f.engine.verifyKey('deepseek');
    f.engine.setKey('deepseek',replacement);
    wait.resolve(); await pending;
    assert.equal(f.engine.connection().providers.deepseek.state,replacement?'unverified':'missing');
  }
});
test('a rejected tutor key pauses the original question and resumes it once after successful verification',async()=>{
  const interrupted=Promise.withResolvers();
  let rejectVerification=false;
  const keys=[];
  const f=await setup({
    onMissingKey:reason=>interrupted.resolve(reason),
    verify:()=>rejectVerification ? new Response(null,{status:401}) : undefined,
    fetcher:async (url,options)=>{
      keys.push(options.headers.Authorization);
      if(keys.length===1)return new Response(null,{status:401});
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({message:'Confirmed receipt.',understanding:none})}}]});
    }
  });
  await f.act('mode',{mode:'chat'});
  const pending=f.act('message',{mode:'chat',message:'Explain this formula.'});
  assert.equal((await interrupted.promise).connection.providers.deepseek.state,'invalid_key');
  assert.equal((await f.engine.request('/api/game')).pending_message.message,'Explain this formula.');
  f.engine.setKey('deepseek','new-key');
  rejectVerification=true;
  await assert.rejects(f.engine.verifyKey('deepseek'));
  assert.equal(keys.length,1);
  rejectVerification=false;
  await f.engine.verifyKey('deepseek');
  const result=await pending;
  assert.deepEqual(keys,['Bearer synthetic-key-never-a-real-credential','Bearer new-key']);
  assert.deepEqual(result.progress.levels.result.chat.messages.map(row=>row.content),['Explain this formula.','Confirmed receipt.']);
  assert.equal(f.verificationCalls.length,3);
});
test('completion order, restart and snapshot validation survive browser saves',async()=>{
 const f=await setup();let result=await f.act('understand_all');assert.equal(result.level_status.proof,'open');
 result=await f.act('restart');assert.equal(result.level_status.proof,'hidden');
 await f.act('save_create',{label:'checkpoint'});await f.act('understand_all');let saved=await f.engine.request('/api/saves');await f.act('save_load',{save_id:saved.saves[0].id});
 assert.deepEqual((await f.engine.request('/api/game')).progress.completed,[]);
 const value=await f.engine.request('/api/save/export');value.progress.game_id='wrong';await assert.rejects(f.act('save_import',{save:value}),/snapshot/);
 assert.deepEqual((await f.engine.request('/api/game')).progress.completed,[]);
});

test('a proof branches to its direct subresults while current saves keep manuscript order', async () => {
  const value = fixtureGame();
  delete value.chinese;
  const convention = (id, scope, owner, parent) => ({id, type:'convention', structural_path:scope, owner, parent, text:id});
  const statement = (id, parent) => ({id, type:'statement', paired:id+'-proof', parent, text:id});
  const proof = id => ({id:id+'-proof', type:'proof', paired:id, parent:id, text:id});
  value.levels = [
    convention('global', '1', 'root', null),
    statement('root', 'local'),
    convention('local', '2.1', 'root', 'global'),
    statement('left', 'left-setting'),
    statement('right', 'root'),
    proof('root'),
    convention('left-setting', '2.1.1', 'left', 'root'),
    proof('left'), proof('right'),
  ];
  const before = structuredClone(value);
  const expectedParents = [null, 'global', 'root', 'root-proof', 'root-proof', 'local', 'left', 'left-setting', 'right'];
  const game = await setup({game:value});
  const initial = await game.engine.request('/api/game');
  assert.deepEqual(initial.game.levels.map(level => level.parent), expectedParents);
  assert.deepEqual(value, before);

  for(const id of ['global','root','local'])await game.act('understand_all',{level_id:id});
  const oldSave = await game.engine.request('/api/save/export');
  let state = await game.act('save_import', {save:oldSave});
  assert.deepEqual(state.progress.completed, oldSave.progress.completed);
  assert.equal(state.level_status.left, 'open');
  assert.equal(state.level_status['root-proof'], 'hidden');
  assert.equal(state.level_status['left-proof'], 'hidden');
  assert.equal(state.level_status.right, 'hidden');
  assert.equal(state.level_status['right-proof'], 'hidden');
  await assert.rejects(game.act('understand_all', {level_id:'root-proof'}), /locked/i);

  const replay = await setup({game:initial.game, storage:game.storage});
  state = await replay.engine.request('/api/game');
  assert.deepEqual(state.game.levels.map(level => level.parent), expectedParents);
  for (const level of value.levels.slice(3)) {
    assert.deepEqual(Object.keys(state.level_status).filter(id => state.level_status[id] === 'open'), [level.id]);
    for (const future of value.levels.slice(value.levels.indexOf(level) + 1)) {
      assert.equal(state.level_status[future.id], 'hidden');
    }
    state = await replay.act('understand_all', {level_id:level.id});
  }
  assert.deepEqual(state.progress.completed, value.levels.map(level => level.id));
});

test('Main Results conventions follow the manuscript context across subsections', async () => {
  const value = fixtureGame();
  delete value.chinese;
  const [statement, proof] = value.levels;
  function setting(id, structural_path, parent, context) {
    return {id, type:'convention', parent, structural_path, owner:statement.id, context:context.map(id => ({id})), text:id};
  }
  value.levels = [
    setting('global', '1', null, []),
    setting('second', '1.1', 'global', ['global']),
    setting('third', '1.2', 'global', ['global', 'second']),
    {...statement, structural_path:'1.2', parent:'third', context:[{id:'global'}, {id:'second'}, {id:'third'}]},
    proof,
  ];
  const fixture = await setup({game:value});
  const state = await fixture.engine.request('/api/game');
  assert.deepEqual(state.game.levels.map(level => level.parent), [null, 'global', 'second', 'third', statement.id]);
  assert.equal(state.level_status.second, 'hidden');
  assert.equal(state.level_status.third, 'hidden');
});
test('failed DeepSeek requests and invented confirmations do not change progress',async()=>{
 for(const status of [402,429,500]){const f=await setup({fetcher:async()=>({ok:false,status})}); await assert.rejects(f.act('start'));assert.equal((await f.engine.request('/api/game')).progress.revision,0);}
 const f=await setup({fetcher:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer({understanding:{kind:'confirm',scope:'level',level_id:'result',quote:'I understand',description:'all'}}))}}]})})}); await assert.rejects(f.act('start'),/current player message/);assert.deepEqual((await f.engine.request('/api/game')).progress.completed,[]);
});

test('the passage button accepts the next lesson even if the tutor invents a whole-level confirmation', async () => {
  const invented = {kind:'confirm', scope:'level', level_id:'result', quote:'I understood this entire level.', description:'whole level'};
  let requests = 0;
  const fixture = await setup({fetcher:async () => ++requests === 1
    ? tutorReply({message:'First passage.'})
    : tutorReply({message:'Next passage.', understanding:invented})});
  const before = await fixture.act('start');
  const result = await fixture.act('understand');
  const guide = result.progress.levels.result;
  assert.equal(requests, 2);
  assert.deepEqual(guide.messages.map(row => row.role), ['assistant', 'user', 'assistant']);
  assert.equal(guide.messages.at(-1).content, 'Next passage.');
  assert.deepEqual(guide.understanding.map(event => [event.level_id, event.scope]), [['result', 'passage']]);
  assert.deepEqual(result.progress.completed, []);
  assert.equal(result.level_status.proof, 'hidden');
  assert.equal(result.round_choices.result[0].action, 'understand');

  await assert.rejects(fixture.act('message', {message:'Please explain.'}), /current player message/);

});

test('a passage is saved before the tutor replies and a retry after reload adds only the next explanation', async () => {
  let failNext, notifyRequested;
  const nextResponse = new Promise(resolve => { failNext = resolve; });
  const requested = new Promise(resolve => { notifyRequested = resolve; });
  let calls = 0;
  const fixture = await setup({fetcher:async () => {
    if (++calls === 1) return tutorReply({message:'First passage.'});
    notifyRequested();
    return nextResponse;
  }});
  const before = await fixture.act('start');
  const turn = fixture.act('understand', {request_id:'confirm-passage'});
  await requested;
  const readFromAnotherTab = await setup({storage:fixture.storage});
  const pending = await readFromAnotherTab.engine.request('/api/game');
  failNext(new Response(null, {status:503}));
  await assert.rejects(turn);
  const guide = pending.progress.levels.result;
  assert.equal(guide.phase, 'awaiting_continuation');
  assert.deepEqual(guide.messages.map(row => row.role), ['assistant', 'user']);
  assert.deepEqual(guide.understanding.map(event => event.scope), ['passage']);
  assert.equal(guide.messages.at(-1).confirms, 0);
  assert.equal(pending.round_choices.result[0].action, 'understand');

  const restored = await setup({storage:fixture.storage});
  assert.deepEqual((await restored.engine.request('/api/game')).progress, pending.progress);
  const result = await restored.act('continue', {request_id:'retry-generation'});
  const resumed = result.progress.levels.result;
  assert.equal(resumed.phase, 'step');
  assert.deepEqual(resumed.messages.map(row => row.role), ['assistant', 'user', 'assistant']);
  assert.deepEqual(resumed.understanding, guide.understanding);
  assert.deepEqual(result.progress.completed, []);
  assert.deepEqual(result.round_choices, pending.round_choices);
  await restored.act('continue', {request_id:'retry-generation'});
  assert.equal(restored.calls.length, 1);

});
test('different tabs reject stale actions and keep confirmed newer progress',async()=>{
 const storage=new MemoryStorage(),a=await setup({storage}),b=await setup({storage});const before=await b.engine.request('/api/game');await a.act('understand_all');
 await assert.rejects(b.engine.request('/api/action',{action:'understand_all',level_id:'result',expected_revision:before.progress.revision}),/Progress changed/);
 assert.deepEqual((await b.engine.request('/api/game')).progress.completed,['result']);
});
test('guide, regular chat and language state remain distinct across reload',async()=>{
 const f=await setup(); await f.act('start');await f.act('mode',{mode:'chat'});
 await f.act('message',{mode:'chat',message:'Please explain the notation.'});await f.act('language',{language:'中文'});
 const next=await setup({storage:f.storage}),value=await next.engine.request('/api/game');assert.equal(value.progress.language,'中文');assert.equal(value.progress.levels.result.messages.length,1);assert.equal(value.progress.levels.result.chat.messages.length,2);
});
test('switching views never creates a Guide response', async () => {
  const fixture=await setup();
  await fixture.act('mode',{mode:'chat'});
  const result=await fixture.act('mode',{mode:'guide',navigation:true});
  assert.deepEqual(result.round_choices,{});
  assert.equal(fixture.calls.length,0);
});

test('malformed or truncated tutor output preserves progress',async()=>{
 for(const content of ['not JSON',JSON.stringify({message:'incomplete'})]){
  const f=await setup({fetcher:async()=>({ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content}}]})})}); await assert.rejects(f.act('start'));assert.equal((await f.engine.request('/api/game')).progress.revision,0);
 }
});

test('a pending reply cannot overwrite progress changed in another tab',async()=>{
 let finish;const pending=new Promise(resolve=>finish=resolve);
 const storage=new MemoryStorage(),a=await setup({storage,fetcher:async()=>{await pending;return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer())}}]})};}}),b=await setup({storage});
 const turn=a.act('start');const rejected=assert.rejects(turn);
 await new Promise(resolve=>setImmediate(resolve));await b.act('understand_all');
 await a.engine.request('/api/game');finish();await rejected;
 assert.deepEqual((await a.engine.request('/api/game')).progress.completed,['result']);
});

test('repeated save imports use bounded, content-free action receipts',async()=>{
 const f=await setup();await f.act('understand_all');
 for(let count=0;count<5;count++){
  const exported=await f.engine.request('/api/save/export');await f.act('save_import',{save:exported});
  const current=await f.engine.request('/api/save/export');
  assert.equal(current.progress.recent_actions.length,1);assert.match(current.progress.recent_actions[0].signature,/^[a-f0-9]{64}$/);
 }
});

test('browser loader bounds parallel downloads and rejects modified manuscript files',async()=>{
 const {loadBrowserGame}=await import(moduleURL);
 const value=fixtureGame(),encoder=new TextEncoder();
 const files=new Map([['game.json',encoder.encode(JSON.stringify(value))]]);
 for(const name of Object.keys(value.snapshot_files)){
  const bytes=encoder.encode('Synthetic source');
  value.snapshot_files[name]=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  files.set(name,bytes);
 }
 for(let index=0;index<9;index++)files.set('snapshot/resource-'+index+'.tex',encoder.encode('Resource '+index));
 files.set('game.json',encoder.encode(JSON.stringify(value)));
 const records={};
 for(const [name,bytes] of files)records[name]={size:bytes.length,sha256:Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('')};
 const manifest=encoder.encode(JSON.stringify({schema:1,launch_mode:'browser',game_id:value.id,files:records}));
 let active=0,peak=0,corrupt=false;
 const fetcher=async (target,options)=>{
  assert.equal(options.credentials,'same-origin','private hosting must retain same-origin authentication');
  const name=new URL(target).pathname.replace('/games/paper/','');
  if(name==='proof2game.json')return new Response(manifest);
  active++;peak=Math.max(peak,active);
  await new Promise(resolve=>setImmediate(resolve));
  active--;
  return new Response(corrupt&&name==='snapshot/main.tex'?encoder.encode('changed'):files.get(name));
 };
 const engine=await loadBrowserGame({fetcher,storage:new MemoryStorage()});
 assert.equal((await engine.request('/api/game')).game.id,value.id);
 assert(peak>1&&peak<=6,'downloads must overlap within a bounded batch');
 corrupt=true;
 await assert.rejects(loadBrowserGame({fetcher,storage:new MemoryStorage()}),/game file changed/i);
});

test('one-click saves sort by time and retain separate undoable deletion and replacement snapshots', async () => {
  const f=await setup();
  const blank=await f.engine.request('/api/save/export');
  const first=(await f.act('save_create')).saves[0];
  await f.act('understand_all');
  const second=(await f.act('save_create')).saves[0];
  const loaded=await f.act('save_load',{save_id:first.id});
  assert.deepEqual(loaded.progress.completed,[]);
  const third=(await f.act('save_create')).saves[0];
  assert.deepEqual([third,second,first].map(record=>record.completed_count),[0,1,0]);
  assert.equal(new Set([third,second,first].map(record=>record.id)).size,3);
  assert(loaded.save_recovery.id);
  const recovered=await f.act('save_recover',{recovery_id:loaded.save_recovery.id});
  assert.deepEqual(recovered.progress.completed,['result']);
  assert.deepEqual(recovered.progress.completed,['result']);
  const imported=await f.act('save_import',{save:blank});
  assert.deepEqual(imported.progress.completed,[]);
  const reopened=await setup({storage:f.storage});
  assert.deepEqual((await reopened.act('save_recover',{recovery_id:imported.save_recovery.id})).progress.completed,['result']);
  const deleted=await reopened.act('save_delete',{save_id:second.id});
  assert.deepEqual(deleted.saves.map(r=>r.id),[third.id,first.id]);
  const restored=await reopened.act('save_undelete',{recovery_id:deleted.save_recovery.id});
  assert.deepEqual(restored.saves,[third,second,first]);
  assert.deepEqual((await reopened.engine.request('/api/saves/'+second.id+'/download')).progress.completed,['result']);
});

test('legacy browser manual saves migrate and invalid imports preserve progress and backup state',async()=>{
  const f=await setup();
  const original=await f.engine.request('/api/save/export');
  const id=crypto.randomUUID();
  f.storage.setItem(f.engine.storageKey,JSON.stringify({progress:original.progress,saves:{[id]:original},recovery:[],generation:1}));
  const opened=await setup({storage:f.storage});
  assert.equal((await opened.engine.request('/api/saves')).saves[0].id,id);
  const before=f.storage.getItem(f.engine.storageKey);
  await assert.rejects(opened.act('save_import',{save:{...original,snapshot_digest:'another-paper'}}),/snapshot/);
  assert.equal(f.storage.getItem(f.engine.storageKey),before);
  await opened.act('save_create');
  assert.deepEqual(await opened.engine.request('/api/saves/'+id+'/download'),original);
});

test('Guide and Chat use text replies, including when the player requests a drawing',async()=>{
  const f=await setup();
  await f.act('start');
  await f.act('mode',{mode:'chat'});
  const question='Draw a unit circle.';
  const state=await f.act('message',{mode:'chat',message:question});
  const {messages,chat}=state.progress.levels.result;
  assert.equal(messages[0].content,'A short explanation.');
  assert.deepEqual(chat.messages.map(message=>message.content),[question,'A short explanation.']);
  assert.equal(f.calls.length,2);
  for(const {options} of f.calls){
    const body=JSON.parse(options.body);
    assert.deepEqual(body.tools.map(tool=>tool.function.name),['update_learning_topic']);
    const schema=JSON.parse(promptText(body).split('Return ONLY a JSON object matching this schema: ')[1]);
    assert(!Object.hasOwn(schema.properties,'illustrations'));
  }
  const beforeRetry=(await f.engine.request('/api/game')).progress;
  await assert.rejects(f.act('retry_image',{mode:'chat',message_index:1}),/Unknown action/);
  assert.deepEqual((await f.engine.request('/api/game')).progress,beforeRetry);
  assert.equal(f.calls.length,2);
});

test('a stale request for the retired drawing tool is rejected without changing progress',async()=>{
  let calls=0;
  const f=await setup({fetcher:async()=>{
    calls++;
    return Response.json({choices:[{finish_reason:'tool_calls',message:{
      tool_calls:[{id:'old-call',type:'function',function:{name:'draw_math_illustration',arguments:'{}'}}]}}]});
  }});
  const before=(await f.engine.request('/api/game')).progress;
  await assert.rejects(f.act('start'),/Unknown tutor tool/);
  assert.equal(calls,1);
  assert.deepEqual((await f.engine.request('/api/game')).progress,before);
});

test('the public topic update precedes a Chat answer without adding player messages',async()=>{
  const sent=Promise.withResolvers(),finish=Promise.withResolvers();
  let calls=0;
  const f=await setup({fetcher:async()=>{
    if(++calls===1) return Response.json({choices:[{finish_reason:'tool_calls',message:{
      tool_calls:[{id:'status',type:'function',function:{name:'update_learning_topic',arguments:JSON.stringify({topic:'The tangent relation'})}}]}}]});
    sent.resolve(); await finish.promise;
    return finalResponse(JSON.stringify({message:'Here is the relation.',understanding:none}));
  }});
  await f.act('mode',{mode:'chat'});
  const pending=f.act('message',{mode:'chat',message:'Which lines are perpendicular?'});
  await sent.promise;
  const snapshot=await f.engine.request('/api/game');
  assert.deepEqual(snapshot.pending_topic,{level_id:'result',mode:'chat',stage:'think',topic:'The tangent relation'});
  finish.resolve();
  const state=await pending;
  assert.equal(state.progress.levels.result.chat.messages.length,2);
  assert.equal(state.pending_topic,null);
});

test('old formats and incomplete histories preserve the current game, source file and independent save', async()=>{
  const f=await setup();
  await f.act('start');
  const id=(await f.act('save_create')).saves[0].id;
  const original=await f.engine.request('/api/saves/'+id+'/download');
  const stored=f.storage.getItem(f.engine.storageKey);
  for(const modify of [
    value=>{value.schema=1;value.kind='mathgrove-save';},
    value=>{value.progress.learning_history=[];},
    value=>{delete value.progress.levels.result.messages[0].predicted_question;},
  ]){
    const source=structuredClone(original);modify(source);
    const bytes=JSON.stringify(source);
    await assert.rejects(f.act('save_import',{save:source}),/format|history|board/i);
    assert.equal(JSON.stringify(source),bytes);
    assert.equal(f.storage.getItem(f.engine.storageKey),stored);
  }
  assert.deepEqual(await f.engine.request('/api/saves/'+id+'/download'),original);
});

test('JSON mode retries an empty or malformed reply once without tools',async()=>{
  for(const malformed of ['   ','{"message":}']){
    let calls=0;
    const f=await setup({fetcher:async(url,init)=>{
      if(++calls===1) return finalResponse(malformed);
      assert.equal(JSON.parse(init.body).tools,undefined);
      return tutorReply();
    }});
    assert.equal((await f.act('start')).progress.levels.result.messages[0].content,'A short explanation.');
    assert.equal(calls,2);
  }
});
test('persistent blank JSON fails with a specific error after one retry',async()=>{
  let calls=0;
  const f=await setup({fetcher:async()=>{calls++;return finalResponse(' ');}});
  await assert.rejects(f.act('start'),/empty or invalid JSON after one retry/);
  assert.equal(calls,2);
});
test('JSON retry still rejects fabricated confirmation and leaves progress unchanged',async()=>{
  let calls=0;const f=await setup({fetcher:async()=>{if(++calls===1)return Response.json({choices:[{finish_reason:'stop',message:{content:' '}}]});return tutorReply({understanding:{kind:'confirm',scope:'level',description:'invented',quote:'yes',level_id:'result'}});}});
  const before=(await f.engine.request('/api/game')).progress;
  await assert.rejects(f.act('start'),/Confirmation/);assert.deepEqual((await f.engine.request('/api/game')).progress,before);
});


test('fenced JSON final replies parse without a second provider call',async()=>{
  let calls=0;
  const f=await setup({fetcher:async()=>{
    calls++;
    return finalResponse('```json\n'+JSON.stringify(answer())+'\n```');
  }});
  const result=await f.act('start');
  assert.equal(calls,1);
  assert.equal(result.progress.levels.result.messages[0].content,'A short explanation.');
});

test('a historical choice reuses the recorded board or commits a new global route only after a valid reply', async()=>{
  const contexts=[];
  let failBranch=false;
  const f=await setup({fetcher:async(_url,init)=>{
    const prompt=promptText(JSON.parse(init.body));
    const context=JSON.parse(prompt.split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
    contexts.push(context);
    if(failBranch) return new Response(null,{status:503});
    if(context.mode==='chat')return finalResponse(JSON.stringify({message:'Private to the old route.',understanding:none}));
    return tutorReply({message:'Board '+contexts.length,step_goal:'I understand point '+contexts.length,
      predicted_question:'Why does point '+contexts.length+' follow?'});
  }});
  await f.act('enter');
  await f.act('start');
  await f.act('understand',{round_index:0});
  await f.act('understand_all');
  await f.act('mode',{level_id:'proof',mode:'chat'});
  await f.act('message',{level_id:'proof',mode:'chat',message:'Second level discussion.'});
  const checkpoint=(await f.act('save_create')).saves[0].id;
  const original=(await f.engine.request('/api/save/export')).progress;
  const beforeCount=contexts.length;
  assert.equal((await f.act('understand',{round_index:0})).reused_round,true);
  assert.equal(contexts.length,beforeCount);
  assert.deepEqual((await f.engine.request('/api/save/export')).progress,original);
  failBranch=true;
  await assert.rejects(f.act('predict',{round_index:0}),/503/);
  assert.deepEqual((await f.engine.request('/api/save/export')).progress,original);
  assert.deepEqual(contexts.at(-1).other_level_conversations,{});
  assert.equal(contexts.at(-1).player_message,'Why does point 1 follow?');
  assert.equal(contexts.at(-1).current_conversation.length,2);
  failBranch=false;
  const changed=await f.act('predict',{round_index:0});
  assert.deepEqual(changed.progress.completed,[]);
  assert.equal(changed.progress.levels.proof,undefined);
  assert.equal(changed.level_status.proof,'hidden');
  assert.equal(changed.progress.levels.result.understanding,undefined);
  assert.equal(changed.round_choices.result[0].action,'predict');
  const second=(await f.act('save_create')).saves[0].id;
  const portable=await f.engine.request('/api/save/export');
  const fresh=await setup();
  await fresh.act('language',{language:'中文'});
  await fresh.act('save_import',{save:portable});
  const branched=await fresh.act('message',{round_index:0,message:'A different question'});
  assert.equal(branched.progress.language,'中文');
  assert.equal(branched.progress.levels.result.messages[1].content,'A different question');
  assert.equal((await fresh.act('message',{round_index:0,message:'A different question'})).reused_round,true);
  assert.equal(fresh.calls.length,1);
  const replay=await f.act('save_load',{save_id:checkpoint});
  assert.deepEqual(replay.progress.levels,original.levels);
  assert.equal(replay.level_status.proof,'open');
  const reset=await f.act('restart');
  assert.deepEqual(reset.progress.levels,{});
  assert.equal(reset.level_status.proof,'hidden');
  assert.equal(reset.saves.length,2);
  assert.deepEqual((await f.act('save_load',{save_id:second})).round_choices,changed.round_choices);
  assert.deepEqual((await f.act('save_load',{save_id:checkpoint})).progress.completed,['result']);
});
test('an obsolete reply cannot commit a historical replacement over another tab', async()=>{
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  let suspend=false;
  const f=await setup({fetcher:async()=>{
    if(suspend){entered.resolve();await release.promise;}
    return tutorReply({});
  }});
  await f.act('start');
  await f.act('understand',{round_index:0});
  await f.act('understand_all');
  const secondTab=await setup({storage:f.storage});
  suspend=true;
  const branch=f.act('predict',{round_index:0});
  await entered.promise;
  const later=await secondTab.act('start',{level_id:'proof'});
  release.resolve();
  await assert.rejects(branch,/changed|cancel|withdraw/i);
  assert.deepEqual((await f.engine.request('/api/game')).progress,later.progress);
});
test('only buttons complete a level and restart also covers direct completion without an opening', async()=>{
  const chat='I understand this whole level.';
  const evidence={kind:'confirm',scope:'level',description:'This whole level',level_id:'result',quote:chat};
  const f=await setup({fetcher:async(_url,init)=>{
    const prompt=promptText(JSON.parse(init.body));
    return prompt.startsWith('Respond to') ? finalResponse(JSON.stringify({message:'Thank you.',understanding:evidence})):
      tutorReply({phase:'goal_confirmation',understanding:prompt.includes('"action":"message"')?evidence:none});
  }});
  await f.act('enter');
  await f.act('understand_all');
  const direct=await f.act('restart');
  assert.deepEqual(direct.progress.completed,[]);
  assert.equal(direct.level_status.proof,'hidden');
  assert.equal(f.calls.length,0);
  await f.act('start');
  const guide=await f.act('message',{round_index:0,message:chat});
  assert.deepEqual(guide.progress.completed,[]);
  await f.act('mode',{mode:'chat'});
  const regular=await f.act('message',{mode:'chat',message:chat});
  assert.deepEqual(regular.progress.completed,[]);
  assert.equal(regular.progress.levels.result.chat.understanding,undefined);
  await f.act('mode',{mode:'guide'});
  const complete=await f.act('complete',{round_index:2});
  assert.deepEqual(complete.progress.completed,['result']);
});

test('a response changed after completing from Original while Chat was selected rewinds later levels', async()=>{
  const f=await setup();
  await f.act('start');
  await f.act('mode',{mode:'chat'});
  await f.act('understand_all',{mode:'chat'});
  await f.act('start',{level_id:'proof'});
  await f.act('mode',{mode:'guide'});
  const result=await f.act('predict',{round_index:0});
  assert.equal(result.progress.levels.proof,undefined);
  assert.deepEqual(result.progress.completed,[]);
  assert.deepEqual(result.round_choices.result[0],{action:'predict'});
});
test('an opening and a confirmed next step each reuse the matching background request',async()=>{
  const f=await setup();
  await f.act('prefetch');
  await f.act('enter');
  await f.act('start');
  assert.equal(f.calls.length,1);
  await f.act('prefetch');
  await f.act('understand',{round_index:0});
  assert.equal(f.calls.length,2);
});

test('Guide rewrites a crowded draft once, saves the mathematical board and speech, and keeps player evidence separate',async()=>{
  const calls=[];
  const crowded={
    board:main('Welcome! We will study strict and non-strict gaps, trichotomy and multiplication.'),
    message:'First we will define both gaps. Second we will cover trichotomy. Third we will prove sign reversal. Fourth we will multiply inequalities.',
  };
  const writing={board:main('\\(a,b\\in\\mathbb R,\\ d=b-a\\)'),message:'Welcome. The difference measures how far the second number lies above the first.',
    step_goal:'I can identify the difference.',predicted_question:'What if the difference is zero?'};
  const fixture=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    return calls.length===1?tutorReply(crowded):finalResponse(JSON.stringify(writing));
  }});
  const result=await fixture.act('start'),turn=result.progress.levels.result.messages[0];
  assert.equal(calls.length,2);
  assert.equal(calls[1].tools,undefined);
  assert.match(calls[1].messages.at(-1).content,/one or two short spoken sentences/i);
  assert.deepEqual([turn.board,turn.content,turn.step_goal,turn.predicted_question],
    [writing.board,writing.message,writing.step_goal,writing.predicted_question]);
  assert.equal(turn.phase,'step');
  assert.equal(result.progress.levels.result.understanding,undefined);
  const portable=await fixture.engine.request('/api/save/export');
  assert(!JSON.stringify(portable).includes(crowded.message));
  const fresh=await setup();
  await fresh.act('language',{language:'中文'});
  const restored=await fresh.act('save_import',{save:portable});
  assert.deepEqual(restored.progress.levels.result.messages[0],turn);
  assert.equal(restored.progress.language,'中文');
  const broken=structuredClone(portable);delete broken.progress.levels.result.messages[0].board;
  await assert.rejects(fresh.act('save_import',{save:broken}),/incomplete Guide board/);
});

test('a predicted question addresses its board and an unsuccessful rewrite keeps all later progress',async()=>{
  const prompts=[];
  const first={board:main('\\(d=b-a\\)'),message:'Focus on the sign of the difference.',predicted_question:'What happens at zero?'};
  const poor={board:main('1. Define the gap\n2. Add gaps\n3. Reverse signs\n4. Multiply\n5. Introduce the next lemma'),
    message:'We will cover several things now.'};
  let reject=false;
  const f=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body),context=JSON.parse(promptText(body).split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
    prompts.push({context,rewrite:body.messages.length>1});
    if(!reject)return tutorReply(first);
    if(body.messages.length===1)return tutorReply(poor);
    return finalResponse(JSON.stringify({...poor,step_goal:'I understand the sign.',predicted_question:'Why?'}));
  }});
  await f.act('start');
  await f.act('understand',{round_index:0});
  await f.act('understand_all');
  await f.act('start',{level_id:'proof'});
  const previous=(await f.engine.request('/api/save/export')).progress;
  reject=true;
  await assert.rejects(f.act('predict',{round_index:0}),/fit one mathematical point/);
  const context=prompts.at(-2).context;
  assert.equal(context.player_message,first.predicted_question);
  assert.deepEqual([context.current_conversation[0].board,context.current_conversation[0].content],[first.board,first.message]);
  assert.deepEqual(context.other_level_conversations,{});
  assert.equal(prompts.filter(row=>row.rewrite).length,1);
  assert.deepEqual((await f.engine.request('/api/save/export')).progress,previous);
});

test('Chinese Guide explanations fit two sentences while ordinary chat retains its requested scope',async()=>{
  const text='第一种情况是等号。第二种情况是严格小于。第三种情况是严格大于。';
  const writing={board:main('\\(d=0\\iff a=b\\)'),message:'看差值的符号。差为零时两个数相等。',step_goal:'我理解差为零的情形。',predicted_question:'严格小于时差的符号呢？'};
  const f=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body),prompt=promptText(body);
    if(prompt.startsWith('Respond to'))return finalResponse(JSON.stringify({message:text,understanding:none}));
    return body.messages.length>1?finalResponse(JSON.stringify(writing)):tutorReply({...writing,message:text});
  }});
  await f.act('language',{language:'中文'});
  const guide=await f.act('start');
  assert.equal(guide.progress.levels.result.messages[0].content,writing.message);
  await f.act('mode',{mode:'chat'});
  const chat=await f.act('message',{mode:'chat',message:'把三种情况都说一下。'});
  assert.deepEqual(chat.progress.levels.result.chat.messages.at(-1),{role:'assistant',content:text});
});

test('several Guide rounds teach from a complete compound item and preserve optional writing across a portable save',async()=>{
  const terms=Array.from({length:5},(_,i)=>'x_{'+i+'}^2');
  const compound=[String.raw`\[`,String.raw`\begin{aligned}`,'S &= '+terms.join('\n+\n'),String.raw`\ge0`,String.raw`\end{aligned}`,String.raw`\]`].join('\n');
  const prompts=[];
  const f=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body),prompt=promptText(body),context=JSON.parse(prompt.split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
    prompts.push(context);
    const board=context.action==='start'||context.player_message==='Repeat'?main(compound):
      context.player_message==='Record a relation'?main(String.raw`\(T_1=x_1^2\)`):[];
    return tutorReply({board,message:'Consider this term.',predicted_question:'What is meant at point '+prompts.length+'?'});
  }});
  let result=await f.act('start');
  for(const message of ['Second term','Third term','Fourth term','Repeat'])result=await f.act('message',{message});
  const turns=result.progress.levels.result.messages.filter(m=>m.role==='assistant');
  assert.equal(turns.length,5);assert.deepEqual(turns.map(m=>m.board),[main(compound),[],[],[],[]]);
  assert.equal(new Set(turns.map(m=>m.predicted_question)).size,5);
  assert.equal(prompts.length,5,'raw source lines of a formula do not consume the oral budget');
  assert.deepEqual(prompts.at(-1).visible_board,main(compound));
  assert(prompts.at(-1).current_conversation.some(m=>m.board?.length===0&&m.predicted_question));
  result=await f.act('message',{message:'Record a relation'});
  assert.equal(f.engine.visibleBoard(result.progress.levels.result).length,2);
  const save=await f.engine.request('/api/save/export'),fresh=await setup();
  const restored=await fresh.act('save_import',{save});
  assert.deepEqual(restored.progress.levels.result.messages,result.progress.levels.result.messages);
  const old=structuredClone(save);
  old.progress.levels.result.messages[0].board=compound;
  assert.deepEqual((await fresh.act('save_import',{save:old})).progress.levels.result.messages[0].board,main(compound));
  const invalid=structuredClone(save);invalid.progress.levels.result.messages[0].board=[];
  await assert.rejects(fresh.act('save_import',{save:invalid}),/incomplete Guide board/);
  const empty=await setup({fetcher:async()=>tutorReply({board:[]})});
  await assert.rejects(empty.act('start'));
  assert.deepEqual((await empty.engine.request('/api/game')).progress.levels,{});
});

test('erasing a side item is a replayable board-only event at the exact Guide screen',async()=>{
  const opening=[...main(String.raw`\(a<b\)`),{kind:'side',math:String.raw`\(1<2\)`}];
  const contexts=[];
  const f=await setup({fetcher:async(_url,init)=>{
    const context=JSON.parse(promptText(JSON.parse(init.body)).split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
    contexts.push(context);
    return tutorReply({board:context.action==='start'?opening:context.player_message==='Append the difference'?main(String.raw`\(b-a>0\)`):[]});
  }});
  await f.act('start');
  let result=await f.act('understand',{round_index:0});
  const before=structuredClone(result.progress.levels.result),round=before.messages.length-1;
  const erase={round_index:round,item_round:0,item_index:1,responses:true};
  await assert.rejects(f.act('erase_side',{...erase,item_index:0}),/side item/);
  await assert.rejects(f.act('erase_side',{...erase,round_index:0}),/latest board/);
  const beforeSave=(await f.act('save_create')).saves[0].id;
  result=await f.act('erase_side',erase);
  const after=result.progress.levels.result,board=(level,at,responses)=>f.engine.visibleBoard(level,at,responses).map(({kind,math})=>({kind,math}));
  assert.deepEqual(after.messages,before.messages);assert.deepEqual(after.understanding,before.understanding);
  assert.deepEqual(result.progress.completed,[]);assert.deepEqual(result.round_choices.result,{0:{action:'understand'}});
  assert.deepEqual(board(after,0,true),opening);
  assert.deepEqual(board(after,round,false),opening);
  assert.deepEqual(board(after,round,true),opening.slice(0,1));
  assert.equal(contexts.length,2,'erasing never calls the model');
  await assert.rejects(f.act('erase_side',erase),/side item/);
  result=await f.act('message',{round_index:round,message:'Append the difference'});
  let state=result.progress.levels.result;
  assert.deepEqual(board(state).map(m=>m.math),[opening[0].math,String.raw`\(b-a>0\)`]);
  assert.deepEqual(contexts.at(-1).visible_board,opening.slice(0,1));
  assert.deepEqual(contexts.at(-1).current_conversation[0].board,opening);
  const save=await f.engine.request('/api/save/export');
  const fresh=await setup();
  result=await fresh.act('save_import',{save});
  assert.deepEqual(board(result.progress.levels.result,round,true),opening.slice(0,1));
  const invalid=structuredClone(save);invalid.progress.levels.result.board_erasures[0].index=0;
  await assert.rejects(fresh.act('save_import',{save:invalid}),/invalid side-item erasure/);
  result=await f.act('predict',{round_index:0});
  state=result.progress.levels.result;
  assert.deepEqual(board(state),opening);
  assert.equal(state.board_erasures,undefined);
  assert.deepEqual(state.messages.filter(m=>m.role==='assistant').map(m=>m.board),[opening,[]]);
  assert.deepEqual((await f.engine.request('/api/saves/'+beforeSave+'/download')).progress.levels.result,before);
  await fresh.act('restart');assert.deepEqual((await fresh.engine.request('/api/game')).progress.levels,{});
});

test('a repaired no-writing round accepts echoed controls and keeps only the original player evidence and phase',async()=>{
  const question='Using the entries already visible on the blackboard, explain in one sentence why a later statement can impose x ≥ 0 without changing the general convention. Please leave the blackboard unchanged for this turn.';
  const fact=main(String.raw`\(x\in\mathbb R\)`),calls=[];
  let replacement={board:[],message:String.raw`A later statement may add \[x\ge0\] as its own hypothesis while the general convention allows every real number.`,
    step_goal:'I understand the local hypothesis.',predicted_question:'Does the same restriction hold elsewhere?',
    phase:'goal_confirmation',understanding:{kind:'confirm',scope:'level',description:'forged',quote:'forged',level_id:'result'},unrelated:'unused'};
  const f=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    const context=JSON.parse(promptText(body).split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
    if(context.action==='start')return tutorReply({board:fact});
    if(body.messages.length===1)return tutorReply({board:[],message:'First detail. Second detail. Third detail.'});
    return finalResponse(JSON.stringify(replacement));
  }});
  await f.act('start');
  const result=await f.act('message',{message:question}),level=result.progress.levels.result,turn=level.messages.at(-1);
  assert.equal(calls.length,3);
  const repair=calls.at(-1),spec=JSON.parse(repair.messages.at(-1).content.split('\nWriting schema: ')[1]);
  assert.deepEqual(spec.required,['board','message','step_goal','predicted_question']);
  assert.equal(spec.properties.board.type,'array');assert.equal(repair.tools,undefined);
  assert.equal(turn.phase,'step');assert.equal(level.understanding,undefined);assert.equal(turn.unrelated,undefined);
  assert.deepEqual(result.progress.completed,[]);assert.deepEqual(turn.board,[]);
  assert.equal(turn.content,String.raw`A later statement may add \(x\ge0\) as its own hypothesis while the general convention allows every real number.`);
  assert.deepEqual(f.engine.visibleBoard(level).map(({kind,math})=>({kind,math})),fact);
  const saved=(await f.engine.request('/api/save/export')).progress;
  for(const board of [[{kind:'main',math:'x',erase:true}], [{kind:'other',math:'x'}], [null], 'malformed writing']){
    replacement={...replacement,board};
    await assert.rejects(f.act('message',{message:'Review this one again.'}),/fit one mathematical point/);
    assert.deepEqual((await f.engine.request('/api/save/export')).progress,saved);
  }
});

test('a short follow-up can reuse existing mathematics without a repair or a duplicate board item',async()=>{
  const fields=[null,'','[]',[]],calls=[];
  const f=await setup({fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body);calls.push(body);
    return calls.length===1?tutorReply({board:main(String.raw`\(x\in\mathbb R\)`)}):
      tutorReply({board:fields[calls.length-2],message:'The convention allows every real number.\n\nThis statement adds its own hypothesis.'});
  }});
  await f.act('start');
  for(let i=0;i<fields.length;i++){
    const result=await f.act('message',{message:'Explain using the current writing '+i+'.'});
    const level=result.progress.levels.result;
    assert.deepEqual(level.messages.at(-1).board,[]);assert.equal(f.engine.visibleBoard(level).length,1);
    assert.equal(level.messages.at(-1).content,'The convention allows every real number. This statement adds its own hypothesis.');
  }
  assert.equal(calls.length,fields.length+1);
});

test('a truncated or blank opening uses a compact format retry and can recover from the actual bound source',async()=>{
  const value=fixtureGame(),source='Throughout, the variables are real and inequalities use the usual order on the real numbers.';
  value.levels[0].text=source;
  const requests=[];
  const f=await setup({game:value,fetcher:async(_url,init)=>{
    const body=JSON.parse(init.body);requests.push(body);
    if(requests.length===1)return Response.json({choices:[{finish_reason:'length',message:{content:'{ "board":'}}]});
    if(requests.length===2)return finalResponse('   ');
    return tutorReply({board:[],message:'A later hypothesis restricts just its own statement.'});
  }});
  const open=await f.act('start'),lesson=open.progress.levels.result,turn=lesson.messages[0];
  assert.equal(turn.source_excerpt,true);assert.deepEqual(turn.board,main(source));assert.equal(turn.phase,'step');
  assert.equal(lesson.understanding,undefined);assert.deepEqual(open.progress.completed,[]);
  assert.equal(requests.length,2);assert.equal(requests[0].reasoning_effort,'medium');
  assert.deepEqual(requests[1].thinking,{type:'disabled'});assert.equal(requests[1].tools,undefined);assert.equal(requests[1].max_tokens,4096);
  assert(!JSON.stringify(requests[1].messages).includes('other_level_conversations'));
  const next=await f.act('message',{message:'Please leave the board unchanged.'});
  const genuine=next.progress.levels.result.messages.at(-1);
  assert.equal(genuine.source_excerpt,undefined);assert.deepEqual(genuine.board,[]);assert.match(genuine.content,/later hypothesis/);
  assert.equal((await f.engine.request('/api/save/export')).progress.levels.result.messages[0].source_excerpt,true);
});

test('a source fallback is limited to opening format failures and keeps a slightly long separated model reply',async()=>{
  const value=fixtureGame();value.levels[0].text='All variables in this statement are real.';
  const ordinary='The new restriction concerns only the variables used in this particular statement, so it changes the set of cases in which you may apply that statement while leaving the manuscript’s standing convention about real variables in force for the results that come afterwards.';
  let calls=0;
  const f=await setup({game:value,fetcher:async()=>{calls++;return tutorReply({board:main('We assume that all variables are real.'),message:ordinary});}});
  const open=await f.act('start');assert.equal(calls,1);
  assert.equal(open.progress.levels.result.messages[0].content,ordinary);assert.equal(open.progress.levels.result.messages[0].source_excerpt,undefined);
  const unavailable=await setup({game:value,fetcher:async()=>new Response('',{status:503})});
  await assert.rejects(unavailable.act('start'),/HTTP 503/);
  assert.deepEqual((await unavailable.engine.request('/api/game')).progress.levels,{});
  const invented=await setup({game:value,fetcher:async()=>tutorReply({understanding:{kind:'confirm',scope:'level',description:'Unfounded',quote:'yes',level_id:'result'}})});
  await assert.rejects(invented.act('start'),/Confirmation/);assert.deepEqual((await invented.engine.request('/api/game')).progress.levels,{});
});
