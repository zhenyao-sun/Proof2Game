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
function finalResponse(content) {return Response.json({choices:[{finish_reason:'stop',message:{content}}]});}
function promptText(body) {return body.messages[0].content;}
function contextOf(init){return JSON.parse(promptText(JSON.parse(init.body)).split('CONTEXT DATA:\n')[1]);}
const exportSave=f=>f.engine.request('/api/save/export');
const stateOf=f=>f.engine.request('/api/game');
const cardAt=(result,col='main',index=-1)=>result.progress.levels.result.columns[col].cards.at(index);
const aux=(f,name,{column,card},extras={})=>f.act(name,{column,card,...extras});
async function setup(options={}){
 const {createBrowserGame}=await import(moduleURL);const storage=options.storage||new MemoryStorage();const calls=[];
 const tutorFetch = async (url,init) => {
   calls.push({url,options:init});
   if (options.fetcher) return options.fetcher(url,init);
   const value=contextOf(init), action=value.action;
   const kind=action==='start'?'opening':action==='branch'?'goal':action==='rewrite'?value.target.kind:
     value.target.kind==='step'?'finish':'step';
   return finalResponse(JSON.stringify({kind,text:value.language==='中文'?'考虑一个实数。':kind==='finish'?'Do you understand this goal?':'Consider one real number.'}));
 };
 const verificationCalls = [];
 const fetcher = async (url, init) => {
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   const body = JSON.parse(init.body);
   if (body.messages[0].content !== 'Reply with OK.') return tutorFetch(url,init);
   verificationCalls.push({url,init});
   const response = await options.verify?.(init);
   return response || Response.json({choices:[{message:{content:'OK'}}]});
 };
 const engine=createBrowserGame(options.game||fixtureGame(),[{file:'snapshot/main.tex',text:'Synthetic source'}],{
   storage,fetcher,onMissingKey:options.onMissingKey,references:options.references
 });
 if(options.authenticated!==false){
   if (engine.connection().providers.deepseek.state==='missing') engine.setKey('deepseek','synthetic-key-never-a-real-credential');
   await engine.verifyKey('deepseek');
 }
 async function act(action,extras={}){const value=await engine.request('/api/game');return engine.request('/api/action',{action,level_id:'result',expected_revision:value.progress.revision,request_id:crypto.randomUUID(),...extras});}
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
  f.engine.prepare('result');
  const resultState=await f.act('start');
  assert.equal(f.calls.length,2);
  assert.equal(resultState.progress.levels.result.columns.main.cards.length,1);
  assert.equal(resultState.progress.levels.later,undefined);
  assert.equal(context().level.id,'result');
  assert.equal(context().level.statement_number,'1.3');
  assert.equal(context().level.structural_path,'1.2');
  assert.deepEqual(context().supporting_levels.map(({id,text})=>[id,text]),[['previous','Prerequisite identity']]);
  assert.equal(context().manuscript,undefined);
  assert.equal(context().other_level_conversations,undefined);
  assert(!prompt().includes('Future convention'));
  await f.act('branch',{card:cardAt(resultState).id,message:'Where is this used?'});
  assert.equal(context().manuscript[0].text,'Synthetic source');
  assert(context().learning.previous);
});

test('anonymous map and prefetch require neither key nor network',async()=>{
 let prompts=0;const f=await setup({authenticated:false,onMissingKey:()=>prompts++});
 assert.equal((await f.engine.request('/api/game')).level_status.result,'open');f.engine.prepare('result');assert.equal(f.calls.length,0);assert.equal(prompts,0);
 await assert.rejects(f.act('start'),/API key/);assert.equal(prompts,1);assert.equal((await f.engine.request('/api/game')).progress.revision,0);
});
test('key goes only to official API; exports, payloads and manual saves exclude it',async()=>{
 const f=await setup(); await f.act('start');
 assert.equal(f.calls[0].url,'https://api.deepseek.com/chat/completions');assert.equal(f.calls[0].options.redirect,'error');assert.equal(f.calls[0].options.credentials,'omit');
 assert.equal(f.calls[0].options.headers.Authorization,'Bearer synthetic-key-never-a-real-credential');
 assert.equal(JSON.parse(f.calls[0].options.body).model,'deepseek-flash');assert.equal(JSON.parse(f.calls[0].options.body).reasoning_effort,'medium');
 await f.act('save_create');const save=await f.engine.request('/api/save/export');assert(!JSON.stringify(save).includes('synthetic-key'));assert(!JSON.stringify(await f.engine.request('/api/game')).includes('synthetic-key'));
 const restored=await setup({storage:f.storage});assert.equal((await restored.engine.request('/api/game')).progress.levels.result.columns.main.cards.length,1);
 restored.engine.setKey('deepseek','');assert.equal(restored.engine.connection().providers.deepseek.state,'missing');assert.equal((await restored.engine.request('/api/game')).progress.levels.result.columns.main.cards.length,1);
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
test('different tabs reject stale actions and keep confirmed newer progress',async()=>{
 const storage=new MemoryStorage(),a=await setup({storage}),b=await setup({storage});const before=await b.engine.request('/api/game');await a.act('understand_all');
 await assert.rejects(b.engine.request('/api/action',{action:'understand_all',level_id:'result',expected_revision:before.progress.revision}),/Progress changed/);
 assert.deepEqual((await b.engine.request('/api/game')).progress.completed,['result']);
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
 const referenceFile='references/SyntheticRef.md';
 const transcript=encoder.encode('<!-- page: 1 -->\nOne.\n\n<!-- page: 2 -->\nLemma 1. Details.\n');
 const sha=bytes=>crypto.subtle.digest('SHA-256',bytes).then(hash=>Buffer.from(hash).toString('hex'));
 value.references=[{key:'SyntheticRef',pages:2}];
 const entry={schema:1,method:'visual-page-images',model:'gpt-6.1-terra',reasoning_effort:'high',pages:2,pdf_sha256:'c'.repeat(64),
   sha256:await sha(transcript),file:referenceFile};
 value.reference_texts={SyntheticRef:entry};
 files.set(referenceFile,transcript);
 files.set('game.json',encoder.encode(JSON.stringify(value)));
 const records={};
 for(const [name,bytes] of files)records[name]={size:bytes.length,sha256:await sha(bytes)};
 const manifest=()=>encoder.encode(JSON.stringify({schema:1,launch_mode:'browser',game_id:value.id,files:records}));
 let active=0,peak=0,corrupt=false;
 const fetcher=async (target,options)=>{
  assert.equal(options.credentials,'same-origin','private hosting must retain same-origin authentication');
  const name=new URL(target).pathname.replace('/games/paper/','');
  if(name==='proof2game.json')return new Response(manifest());
  active++;peak=Math.max(peak,active);
  await new Promise(resolve=>setImmediate(resolve));
  active--;
  return new Response(corrupt===name?encoder.encode('changed'):files.get(name));
 };
 const engine=await loadBrowserGame({fetcher,storage:new MemoryStorage()});
 assert.equal((await engine.request('/api/game')).game.id,value.id);
 assert(peak>1&&peak<=6,'downloads must overlap within a bounded batch');
 for(const name of ['snapshot/main.tex',referenceFile]){
   corrupt=name;
   await assert.rejects(loadBrowserGame({fetcher,storage:new MemoryStorage()}),/game file changed/i);
 }
 corrupt=false;
 delete records[referenceFile];
 await assert.rejects(loadBrowserGame({fetcher,storage:new MemoryStorage()}),/incomplete reference transcriptions/i);
});

test('branch continuation and rewrite receive the exact cited page, never unchecked OCR',async()=>{
  const value=fixtureGame();
  value.levels[0].text=String.raw`A walker follows a local rule, and a later construction cites \cite{SyntheticRef}.`;
  value.references=[
    {key:'SyntheticRef',version:'v3',title:'Exact Edition',pages:2,default_page:1,locations:[{label:'Definition 1.2',physical_pages:[2]}]},
    {key:'Elsewhere',version:'v1',title:'Another source',pages:1,default_page:1,locations:[]}
  ];
  const references=new Map([
    ['SyntheticRef',[
      {page:1,blocks:['Unrelated first page.']},
      {page:2,blocks:['**Definition 1.2.** The test defines a square.','[unclear] corrupted equation.','**Theorem 1.3.** The result holds in law.']}
    ]],
    ['Elsewhere',[{page:1,blocks:['**Definition 1.2.** Not the requested edition.']}]]
  ]);
  const f=await setup({game:value,references});
  const requests=()=>f.calls.map(call=>contextOf(call.options));
  const start=await f.act('start');
  assert.equal(requests().at(-1).reference_evidence,undefined,'a citation in the lesson does not make the opening a literature query');
  const local=await aux(f,'advance',start.destination);
  assert.equal(requests().at(-1).reference_evidence,undefined,'an ordinary next step uses the manuscript');
  await aux(f,'rewrite',local.destination,{message:'Explain this local rule more slowly.'});
  assert.equal(requests().at(-1).reference_evidence,undefined,'rewriting a local fact does not use unrelated OCR');
  const goal=await aux(f,'branch',{column:'main',card:cardAt(start).id},
    {message:'SyntheticRef 的定义 1.2 是什么？'});
  assert.equal(requests().at(-1).reference_evidence,undefined,'the branch goal only states the question');
  const step=await aux(f,'advance',goal.destination);
  const [excerpt]=requests().at(-1).reference_evidence;
  assert.deepEqual([excerpt.key,excerpt.version,excerpt.page],['SyntheticRef','v3',2]);
  assert.match(excerpt.text,/defines a square/);
  assert.doesNotMatch(JSON.stringify(requests().at(-1).reference_evidence),/corrupted|Another source|Unrelated/);
  await aux(f,'rewrite',step.destination,{message:'Can you explain Theorem 1.3 as well?'});
  assert.match(requests().at(-1).reference_evidence[0].text,/holds in law/);
  const unknown=await aux(f,'branch',{column:'main',card:cardAt(start).id},{message:'SyntheticRef Theorem 9.99?'});
  const calls=f.calls.length;
  const unavailable=await aux(f,'advance',unknown.destination);
  assert.equal(f.calls.length,calls);
  assert.match(cardAt(unavailable,unknown.destination.column).text,/cannot verify the requested item/);
  const finish=await aux(f,'advance',unavailable.destination);
  assert.equal(cardAt(finish,unknown.destination.column).kind,'finish');
  assert.equal(f.calls.length,calls);
});

test('the sentence tutor gets selected physical pages and flags link-only evidence',async()=>{
  const {referencePages}=await import('../assets/game-runtime/reference-evidence.mjs');
  const {dialogueMessages}=await import('../assets/game-runtime/reader-chat.mjs');
  const quote=String.raw`Use \cite{SyntheticRef}*{Lemma 1}.`;
  const level={id:'claim',title:'A claim',component_tex:quote};
  const version='v2';
  const fixture={levels:[level],reading:{claim:[{en:[0,quote.length]}]},
    references:[{key:'SyntheticRef',version,pages:9,default_page:7,
      locations:[{label:'Lemma 1',physical_pages:[7]},{label:'Lemma 2',physical_pages:[9]}]}],
    reference_page_plans:{SyntheticRef:{context_pages:[],link_only_pages:[9]}}};
  const file='references/SyntheticRef.md';
  const content=new TextEncoder().encode('<!-- page: 7 -->\n**Lemma 1.** The available proof.');
  const sha=Buffer.from(await crypto.subtle.digest('SHA-256',content)).toString('hex');
  fixture.reference_texts={SyntheticRef:{schema:2,method:'visual-page-images',model:'gpt-6.1-terra',
    reasoning_effort:'high',pages:9,pdf_sha256:'a'.repeat(64),sha256:sha,physical_pages:[7],file}};
  const manifest={files:{[file]:{sha256:sha,size:content.length}}};
  const pages=referencePages(fixture,manifest,{[file]:content});
  const ask=question=>JSON.parse(dialogueMessages(fixture,level,[{sentence:0,question}],pages)[0].content);
  const available=ask('Explain Lemma 1 in SyntheticRef.');
  assert.equal(available.reference_excerpts[0].page,7);
  assert.equal(available.reference_excerpts[0].version,version);
  assert.equal(available.reference_limit,undefined);
  const omitted=ask('What does SyntheticRef say on page 9?');
  assert.equal(omitted.reference_excerpts,undefined);
  assert.match(omitted.reference_limit,/insufficient original text/);
  fixture.reference_texts.SyntheticRef.physical_pages=[9];
  assert.throws(()=>referencePages(fixture,manifest,{[file]:content}),/Unverified reference transcription/);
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

test('card goals, planar column groups, independent finish, stable replacement and exact pruning',async()=>{
  const f=await setup();
  const start=(await f.act('start')).destination;
  const one=(await aux(f,'branch',start,{message:'first topic'})).destination;
  const nested=(await aux(f,'branch',one,{message:'nested topic'})).destination;
  const two=(await aux(f,'branch',start,{message:'second topic'})).destination;
  const step=(await aux(f,'advance',start)).destination;
  const lower=(await aux(f,'branch',step,{message:'lower topic'})).destination;
  const {planarColumns,directBranches}=await import('../assets/game-runtime/card-tree.mjs');
  let lesson=(await stateOf(f)).progress.levels.result;
  assert.deepEqual(planarColumns(lesson),['main',lower.column,one.column,nested.column,two.column]);
  assert.deepEqual(directBranches(lesson,lesson.columns.main).map(c=>c.id),[one.column,two.column,lower.column]);
  const branchStep=(await aux(f,'advance',one)).destination;
  const finish=(await aux(f,'advance',branchStep)).destination;
  let state=await aux(f,'advance',finish);
  assert.deepEqual(state.destination,start);assert.equal(state.finished,'branch');assert.deepEqual(state.progress.completed,[]);
  const rewritten=await aux(f,'rewrite',step,{message:'Please use another example.'});
  assert.deepEqual(rewritten.destination,step);
  assert.equal(rewritten.progress.levels.result.columns[lower.column].origin.card,step.card);
  assert.equal(cardAt(rewritten).feedback.length,1);
  const mainFinish=(await aux(f,'advance',step)).destination;
  state=await aux(f,'advance',mainFinish);assert.deepEqual(state.progress.completed,['result']);
  await f.act('start',{level_id:'proof'});await f.act('understand_all',{level_id:'proof'});
  const later=(await stateOf(f)).progress.levels.proof;
  const saved=(await f.act('save_create')).saves[0];
  state=await aux(f,'delete',step);lesson=state.progress.levels.result;
  assert.deepEqual(state.destination,start);assert(!lesson.columns[lower.column]);assert.equal(lesson.columns.main.cards.length,1);
  assert.equal(cardAt(state).understood,false);assert(lesson.columns[nested.column]);assert.deepEqual(state.progress.completed,[]);
  assert.equal(state.level_status.proof,'hidden');assert.deepEqual(state.progress.levels.proof,later);
  state=await f.act('understand_all');assert.deepEqual(state.progress.completed,['result','proof']);
  state=await aux(f,'delete',one);assert.deepEqual(state.destination,start);
  assert(!state.progress.levels.result.columns[nested.column]);assert(state.progress.levels.result.columns[two.column]);
  await aux(f,'delete',start);
  for(let i=0;i<30 && !(await stateOf(f)).progress.levels.result.columns.main.cards.length;i++) await new Promise(r=>setImmediate(r));
  state=await stateOf(f);assert.equal(cardAt(state).kind,'opening');assert.notEqual(cardAt(state).id,start.card);
  assert.equal(state.level_status.proof,'hidden');assert.deepEqual(state.progress.levels.proof,later);
  state=await f.act('save_load',{save_id:saved.id});assert.deepEqual(state.progress.completed,['result','proof']);
  assert(state.progress.levels.result.columns[nested.column]);assert(state.progress.levels.result.columns[lower.column]);
});

test('confirmed step survives failure and reload exactly once; failed branches allow editing their submitted text',async()=>{
  let unavailable=false;
  const f=await setup({fetcher:async(_,init)=>{
    const {action}=contextOf(init);if(unavailable)return new Response(null,{status:503});
    return finalResponse(JSON.stringify({kind:action==='start'?'opening':action==='branch'?'goal':'step',text:'Consider this example.'}));
  }});
  const start=(await f.act('start')).destination;
  unavailable=true;await assert.rejects(aux(f,'advance',start));
  let s=await stateOf(f);assert.equal(cardAt(s).understood,true);assert.equal(s.progress.levels.result.columns.main.cards.length,1);
  const job=Object.values(s.progress.levels.result.pending)[0];assert.equal(job.error,'network');
  const reloaded=await setup({storage:f.storage});
  s=await reloaded.act('retry',{job:job.id});assert.equal(s.progress.levels.result.columns.main.cards.length,2);
  assert.equal(cardAt(s,'main',0).understood,true);assert.equal(Object.keys(s.progress.levels.result.pending).length,0);
  await assert.rejects(aux(f,'branch',start,{message:'first wording'}));
  s=await stateOf(f);const failed=Object.values(s.progress.levels.result.pending)[0];assert.equal(failed.message,'first wording');
  unavailable=false;s=await aux(f,'branch',start,{replace_job:failed.id,message:'edited topic'});
  const child=s.progress.levels.result.columns[s.destination.column];assert.equal(child.topic,'edited topic');assert.equal(child.order,failed.order);
  assert.equal(Object.keys(s.progress.levels.result.pending).length,0);
});

test('late generation cannot add a successor after deletion, rewrite, or a restored checkpoint',async()=>{
  for(const invalidate of ['delete','rewrite','save_load']) {
    const received=Promise.withResolvers(), reply=Promise.withResolvers();
    const f=await setup({fetcher:async(_,init)=>{
      const c=contextOf(init);
      if(c.action==='advance'){received.resolve();await reply.promise;} // Deliberately ignore AbortSignal.
      return finalResponse(JSON.stringify({kind:c.action==='advance'?'step':'opening',text:'Consider one variable.'}));
    }});
    const start=(await f.act('start')).destination;
    const save=(await f.act('save_create')).saves[0];
    const pending=aux(f,'advance',start);await received.promise;
    if(invalidate==='save_load')await f.act(invalidate,{save_id:save.id});
    else await aux(f,invalidate,start,invalidate==='rewrite'?{message:'Use smaller steps.'}:{});
    reply.resolve();await pending;
    const s=await stateOf(f);assert(!s.progress.levels.result.columns.main.cards.some(card=>card.kind==='step'));
    assert.deepEqual(s.progress.completed,[]);
  }
});

test('language restarts one pending action, preserving its target and the original card language',async()=>{
  const waiting=Promise.withResolvers(), late=Promise.withResolvers();
  const f=await setup({fetcher:async(_,init)=>{
    const c=contextOf(init);
    if(c.action==='branch'&&c.language==='English'){waiting.resolve();await late.promise;}
    return finalResponse(JSON.stringify({kind:c.action==='branch'?'goal':'opening',text:c.language==='中文'?'理解平方。':'Understand a square.'}));
  }});
  const start=(await f.act('start')).destination;
  const pending=aux(f,'branch',start,{message:'a square'});await waiting.promise;
  await f.act('language',{language:'中文'});late.resolve();const result=await pending;
  assert(result.destination);const s=await stateOf(f),lesson=s.progress.levels.result;
  assert.equal(lesson.columns.main.cards[0].language,'English');assert.equal(Object.keys(lesson.columns).length,2);
  assert.equal(lesson.columns[result.destination.column].cards[0].language,'中文');
  const manual=await exportSave(f);await f.act('language',{language:'English'});
  assert.equal((await f.act('save_import',{save:manual})).progress.language,'English');
});

test('current-format imports bind to the exact game, validate the tree, preserve backups and reject old formats',async()=>{
  const f=await setup();const start=(await f.act('start')).destination;
  const child=(await aux(f,'branch',start,{message:'topic'})).destination.column;
  const original=await exportSave(f);
  for(const change of [s=>s.schema=2,s=>s.snapshot_digest='different',s=>s.progress.levels.result.columns[child].origin.column=child,
    s=>s.progress.completed=['proof'],s=>s.progress.levels.result.columns.main.cards[0].feedback=[{text:'corrupt'}]]) {
    const invalid=structuredClone(original);change(invalid);
    await assert.rejects(f.act('save_import',{save:invalid}));assert.deepEqual((await exportSave(f)).progress,original.progress);
  }
});

test('opening and next-card preparation remains invisible and is reused on the matching action',async()=>{
  const f=await setup();await stateOf(f);
  f.engine.prepare('result');await new Promise(r=>setImmediate(r));
  assert.equal(f.calls.length,1);assert.deepEqual((await stateOf(f)).progress.levels,{});
  const start=(await f.act('start')).destination;assert.equal(f.calls.length,1);
  f.engine.prepare('result');await new Promise(r=>setImmediate(r));
  assert.equal(f.calls.length,2);assert.equal(cardAt(await stateOf(f)).understood,false);
  await aux(f,'advance',start);assert.equal(f.calls.length,2);
});

test('literal LaTeX JSON delimiters are repaired only within card text; fabricated fields and multi-sentence replies fail',async()=>{
  const f=await setup({fetcher:async()=>finalResponse(String.raw`{"kind":"opening","text":"Consider \(x=\frac{1}{2}\)."}`)});
  const start=await f.act('start');assert.equal(cardAt(start).text,String.raw`Consider \(x=\frac{1}{2}\).`);assert.equal(f.calls.length,1);
  for(const raw of ['{"kind":"opening","text":"A fact. Another fact."}','{"kind":"opening","text":"One fact.","complete":true}','broken']){
    const bad=await setup({fetcher:async()=>finalResponse(raw)});await assert.rejects(bad.act('start'));
    const s=await stateOf(bad);assert.equal(bad.calls.length,2);assert.equal(s.progress.levels.result.columns.main.cards.length,0);
    assert.deepEqual(s.progress.completed,[]);assert.equal(Object.values(s.progress.levels.result.pending)[0].error,'tutorFormat');
  }
});

test('only a dedicated question may finish, after a teaching step; clarifying a finish returns to a teaching step',async()=>{
  let mixedKind='step';
  const f=await setup({fetcher:async(_,init)=>{
    const c=contextOf(init), repair=JSON.parse(init.body).messages.length>1;
    let kind=c.action==='start'?'opening':c.action==='branch'?'goal':'finish',text='Understand one square.';
    if(c.action==='advance' && c.target.kind==='goal'){if(repair)kind='step';}
    else if(c.action==='advance'){
      if(!repair)kind=mixedKind;
      text=repair?'Do you now understand the branch goal?':'For example, zero is real; do you understand the goal?';
    }
    else if(c.action==='rewrite')kind=repair?'step':'finish';
    return finalResponse(JSON.stringify({kind,text}));
  }});
  const start=(await f.act('start')).destination;
  const goal=(await aux(f,'branch',start,{message:'an example'})).destination;
  let state=await aux(f,'advance',goal);const step=state.destination;
  assert.equal(cardAt(state,goal.column).kind,'step');
  state=await aux(f,'advance',step);const finish=state.destination;
  assert.equal(cardAt(state,goal.column).text,'Do you now understand the branch goal?');
  state=await aux(f,'rewrite',finish,{message:'Why zero?'});
  assert.equal(cardAt(state,goal.column).kind,'step');assert.equal(cardAt(state,goal.column).understood,false);
  mixedKind='finish';
  state=await aux(f,'advance',finish);assert.equal(state.finished,undefined);
  assert.equal(cardAt(state,goal.column).kind,'finish');
  state=await aux(f,'advance',state.destination);assert.equal(state.finished,'branch');assert.deepEqual(state.destination,start);
});

test('valid JSON control escapes recover literal TeX commands inside math without changing genuine whitespace',async()=>{
  const fixtures=[
    [String.raw`{"kind":"opening","text":"Compare $\theta$, $\rho$, and $x\neq y$."}`,
      String.raw`Compare $\theta$, $\rho$, and $x\neq y$.`],
    [String.raw`{"kind":"opening","text":"Read $$\frac{\beta}{\tau}\rightarrow\nabla f$$."}`,
      String.raw`Read $$\frac{\beta}{\tau}\rightarrow\nabla f$$.`],
    [String.raw`{"kind":"opening","text":"Read \\(\nu+\\theta\\) and \\[\right|\rho\right|\\]."}`,
      String.raw`Read \(\nu+\theta\) and \[\right|\rho\right|\].`],
    [String.raw`{"kind":"opening","text":"Read \\begin{aligned}x&=\theta\\end{aligned}."}`,String.raw`Read \begin{aligned}x&=\theta\end{aligned}.`],
    [JSON.stringify({kind:'opening',text:'Read\nnext\tword\rhere and $x+\ny+\tz$.'}),'Read\nnext\tword\rhere and $x+\ny+\tz$.'],
    [String.raw`{"kind":"opening","text":"Read\ntext\trho and $x+\u000ay+\\rho$."}`,'Read\ntext\trho and $x+\ny+\\rho$.'],
    [String.raw`{"kind":"opening","text":"Read\nthis \(x=\theta\) now."}`,'Read\nthis '+String.raw`\(x=\theta\) now.`]
  ];
  for(const [raw,expected] of fixtures) {
    const f=await setup({fetcher:async()=>finalResponse(raw)});
    assert.equal(cardAt(await f.act('start')).text,expected);assert.equal(f.calls.length,1);
  }
});
