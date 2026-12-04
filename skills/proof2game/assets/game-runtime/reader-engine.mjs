import {createSaveStore, saveSummary} from './save-store.mjs';
import {createConnections} from './ai-connection.mjs';
import {createLevelTree} from './level-tree.mjs';
import {dialogueMessages, requestDeepSeek} from './reader-chat.mjs';
import {referencePages} from './reference-evidence.mjs';

export function createBrowserGame(sourceGame, readingIndex, {readingDigest, storage=localStorage, fetcher=fetch, onMissingKey=()=>{}, onConnectionChange=()=>{}, references=new Map()}={}) {
const game={...sourceGame};
const MODEL=game.model;
if(MODEL!=='deepseek-flash')throw new Error('The tutor requires deepseek-flash.');
const STORE='proof2game:'+location.pathname+':'+game.id+':reading-v1';

const ENGLISH = 'English';
const CHINESE = '中文';
const languages = [ENGLISH, CHINESE];
const SAVE_FORMAT = 'proof2game-save';
const REVISION = 4;
const chatErrors = ['keyRejected','balance','rateLimited','chatNetwork','emptyReply'];
const actionDigest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),byte=>byte.toString(16).padStart(2,'0')).join('');
const fail = (message, status=400, code) => {
  const error=new Error(message);
  error.status=status;error.publicCode=code;
  throw error;
};
const copy = value => structuredClone(value);

if(game.schema!==1||!game.id||!game.snapshot_digest||!Array.isArray(game.levels)||!game.levels.length)fail('Unsupported game package.');
const {levels: mapLevels, byId, levelStatus}=createLevelTree(game.levels,fail);
game.levels=mapLevels;
if(!game.snapshot_files || !Object.keys(game.snapshot_files).length) fail('Package snapshot checksums are missing.');

const bilingual=game.chinese!==undefined;
const languageOf=value=>bilingual&&value.language===CHINESE?CHINESE:ENGLISH;
if(bilingual){
  const translation=game.chinese;
  if(!translation||
      !Array.isArray(translation.files)||!translation.levels)fail('Incomplete Chinese manuscript.');
  const files=new Set(translation.files);
  if([...files].some(relative=>typeof relative!=='string'||!relative.startsWith('translation/zh/')||
      !Object.hasOwn(game.snapshot_files,relative)))fail('Unverified Chinese manuscript resource.');
  for(const level of game.levels){
    const localized=Object.hasOwn(translation.levels,level.id)&&translation.levels[level.id];
    const file='translation/zh/'+level.source_file?.replace(/^snapshot\//,'');
    if(!files.has(file)||typeof localized?.text!=='string'||typeof localized.title!=='string')fail('Missing Chinese text or title for a level.');
  }
}

if(readingIndex?.schema!==1 || readingIndex.snapshot_digest!==game.snapshot_digest || !readingIndex.levels ||
   Object.keys(readingIndex.levels).length!==game.levels.length || !/^[a-f0-9]{64}$/.test(readingDigest)){
  fail('Unverified sentence index.');
}
for(const level of game.levels){
  const source = {en:level.component_tex, zh:game.chinese.levels[level.id].text};
  const ranges = readingIndex.levels[level.id];
  if(!Array.isArray(ranges)||!ranges.length)fail('Missing sentence index for '+level.id+'.');
  for(const language of ['en','zh']){
    let start=0;
    for(const card of ranges){
      const range=card[language];
      if(!Array.isArray(range)||range.length!==2||range[0]!==start||
          !Number.isSafeInteger(range[1])||range[1]<=start||range[1]>source[language].length||
          !source[language].slice(...range).trim())fail('Invalid sentence range.');
      start=range[1];
    }
    if(start!==source[language].length)fail('Sentence index omits part of '+level.id+'.');
  }
}
game.reading=readingIndex.levels;
const count = levelId => game.reading[levelId].length;
const blankLevel = () => ({understood:0,turns:[]});
function validLevel(levelId, record) {
  const total=count(levelId);
  return record && Object.keys(record).every(key=>['understood','turns'].includes(key)) &&
    Number.isSafeInteger(record.understood) && record.understood>=0 && record.understood<=total &&
    Array.isArray(record.turns) && new Set(record.turns.map(turn=>turn?.id)).size===record.turns.length &&
    record.turns.every(turn=>turn && Object.keys(turn).every(key=>['id','sentence','language','question','answer','error'].includes(key)) &&
      typeof turn.id==='string' && turn.id.length>0 && turn.id.length<=100 &&
      Number.isSafeInteger(turn.sentence) && turn.sentence>=0 && turn.sentence<total && turn.sentence<=record.understood &&
      languages.includes(turn.language) && typeof turn.question==='string' && !!turn.question.trim() &&
      (turn.answer===null ? turn.error===undefined || chatErrors.includes(turn.error) :
        typeof turn.answer==='string' && !!turn.answer.trim() && turn.error===undefined));
}
function completedPrefix(value){
  const completed=[];
  for(const level of game.levels){
    if(value.levels[level.id]?.understood!==count(level.id))break;
    completed.push(level.id);
  }
  return completed;
}
const blankProgress = () => ({schema:REVISION, game_id:game.id, snapshot_digest:game.snapshot_digest, reading_digest:readingDigest, language:ENGLISH,
  completed:[], levels:{}, revision:0, recent_actions:[]});
function validateProgress(value) {
  if (value?.schema !== REVISION) fail('Unsupported save format.',400,'unsupportedSave');
  if (value.game_id !== game.id || value.snapshot_digest !== game.snapshot_digest || value.reading_digest!==readingDigest) {
    fail('Save belongs to a different game snapshot.',400,'saveMismatch');
  }
  const valid = Object.keys(value).every(k => ['schema','game_id','snapshot_digest','reading_digest','language','completed','levels','revision','recent_actions'].includes(k)) &&
    languages.includes(value.language) && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    value.levels && typeof value.levels === 'object' && !Array.isArray(value.levels) &&
    Object.entries(value.levels).every(([id,level]) => byId.has(id) && validLevel(id,level)) &&
    JSON.stringify(value.completed) === JSON.stringify(completedPrefix(value)) &&
    Object.keys(value.levels).every(id=>levelStatus(value,id)!=='hidden') &&
    Array.isArray(value.recent_actions) && value.recent_actions.length <= 50 &&
    value.recent_actions.every(a => a && typeof a.id === 'string' && typeof a.signature === 'string' && /^[0-9a-f]{64}$/.test(a.signature) &&
      Object.keys(a).every(k => ['id','signature','revision','save_recovery'].includes(k)));
  if (!valid) fail('Invalid reading save. Current progress was preserved.',400,'invalidSave');
  return value;
}

function savedEnvelope(value,label='Manual save'){
  return {schema:REVISION,kind:SAVE_FORMAT,game_id:game.id,snapshot_digest:game.snapshot_digest,reading_digest:readingDigest,created_at:new Date().toISOString(),label,progress:copy(value)};
}
function importProgress(value){
  if(value?.schema!==REVISION)fail('This save format is unsupported. The original save is preserved.',400,'unsupportedSave');
  if(value?.kind!==undefined && value.kind!==SAVE_FORMAT)fail('Unknown save format.',400,'unsupportedSave');
  if(value?.kind===SAVE_FORMAT){
    if(value.game_id!==game.id||value.snapshot_digest!==game.snapshot_digest||value.reading_digest!==readingDigest)fail('Save does not match this game snapshot.',400,'saveMismatch');
    value=value.progress;
  }
  const candidate=copy(value);
  try{return validateProgress(candidate);}
  catch(error){error.publicCode??='invalidSave';throw error;}
}

const connections = createConnections({
  storage,
  models: {deepseek: MODEL},
  checks: {
    async deepseek(key, signal) {
      const response = await fetcher('https://api.deepseek.com/chat/completions', {
        method: 'POST', credentials: 'omit', redirect: 'error', signal,
        headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + key},
        body: JSON.stringify({model: MODEL, messages: [{role: 'user', content: 'Reply with OK.'}]})
      });
      if (!response.ok) throw Object.assign(new Error('DeepSeek verification failed.'), {
        reason: response.status === 401 ? 'invalid_key' : response.status === 402 ? 'balance' : 'failed'
      });
      const reply = (await response.json()).choices?.[0]?.message?.content;
      if (typeof reply !== 'string' || !reply.trim()) throw new Error('DeepSeek returned no test reply.');
    }
  },
  onChange: onConnectionChange, onRequired: onMissingKey
});
const saveStore=createSaveStore(STORE,storage,blankProgress,validateProgress);
let progress=blankProgress(), local={progress,generation:0,saves:{},recovery:{}};
async function sync(){
  const latest=await saveStore.read();
  if(latest.generation<local.generation)return;
  validateProgress(latest.progress);
  local=latest;
  progress=latest.progress;
}
async function writeProgress(record,expected,updates={},removed=[]){
  try{await saveStore.write(record,expected,updates,removed);}
  catch(error){
    if(error.name==='QuotaExceededError')fail('This device is out of save storage. Download your progress and free space.',507,'saveQuota');
    throw error;
  }
  local=record;progress=record.progress;
}
async function readRecord(id){
  if(typeof id!=='string'||!Object.hasOwn(local.saves,id))fail('This save was not found.',404,'saveMissing');
  const record=await saveStore.snapshot(id);
  if(!record)fail('This save was not found.',404,'saveMissing');
  return {...record,progress:importProgress(record)};
}
function listSaves(){
  return Object.values(local.saves).sort((a,b)=>b.created_at.localeCompare(a.created_at)||(b.sequence||0)-(a.sequence||0));
}
async function saveAction(request,signature){
  const previous=local;
  const record={...previous,generation:previous.generation+1,saves:{...previous.saves},recovery:{...previous.recovery}};
  const updates={},removed=[],now=Date.now();
  let next=copy(progress),recovery=null;
  const id=request.save_id,token=request.recovery_id;
  if(request.action==='save_create'){
    const label=request.label??'Manual save';
    if(typeof label!=='string'||!label.trim()||label.length>150)fail('Enter a save name of at most 150 characters.');
    const id=crypto.randomUUID(),envelope=savedEnvelope(progress,label.trim());
    if(request.label===undefined)envelope.label+=' · '+envelope.created_at;
    updates[id]=envelope;record.saves[id]=saveSummary(id,envelope);
  }else if(request.action==='save_delete'){
    if(typeof id!=='string'||!Object.hasOwn(record.saves,id))fail('This save was not found.',404,'saveMissing');
    recovery={id:crypto.randomUUID(),action:request.action,expires_at:now+12000};
    record.recovery[recovery.id]={...recovery,summary:record.saves[id]};
    delete record.saves[id]; // Keep the immutable snapshot until the undo period ends.
  }else if(request.action==='save_undelete'){
    const deleted=Object.hasOwn(record.recovery,token)&&record.recovery[token];
    if(deleted?.action!=='save_delete'||deleted.expires_at<=now)fail('The time to undo this deletion has expired.',409,'undoExpired');
    record.saves[deleted.summary.id]=deleted.summary;delete record.recovery[token];
  }else{
    let source;
    if(request.action==='save_recover'){
      const entry=Object.hasOwn(record.recovery,token)&&record.recovery[token];
      if(!['save_load','save_import'].includes(entry?.action))fail('This restore point is unavailable.',404,'saveMissing');
      source=await saveStore.snapshot(token);
    }else source=request.action==='save_load'?await readRecord(id):request.save;
    const candidate=importProgress(source);
    if(bilingual)candidate.language=languageOf(progress);
    const backupId=crypto.randomUUID();
    record.recovery[backupId]={id:backupId,action:request.action,created_at:now};
    updates[backupId]=savedEnvelope(progress,'Before restore');
    if(request.action!=='save_recover')recovery={id:backupId,action:request.action};
    next=candidate;next.recent_actions=[];
  }
  for(const [key,entry] of Object.entries(record.recovery)){
    if(entry.action==='save_delete'&&entry.expires_at<=now){removed.push(entry.summary.id);delete record.recovery[key];}
  }
  const backups=Object.keys(record.recovery).filter(key=>record.recovery[key].action!=='save_delete');
  for(const key of backups.slice(0,-5)){removed.push(key);delete record.recovery[key];}
  next.revision=previous.progress.revision+1;
  next.recent_actions=[...next.recent_actions,{id:request.request_id||crypto.randomUUID(),signature,revision:next.revision,...(recovery?{save_recovery:recovery}:{})}].slice(-50);
  if (['save_load','save_import','save_recover'].includes(request.action)) record.run_epoch=crypto.randomUUID();
  record.progress=next;
  await writeProgress(record,previous.generation,updates,removed);
  notify();
  return {...payload(),...(recovery?{save_recovery:recovery}:{})};
}

const running = new Map();
let serial = Promise.resolve();

function payload() {
  const result = copy(progress);
  delete result.recent_actions;
  return {game, progress:result, saves:listSaves(), connection:{...connections.snapshot(),model:MODEL},
    level_status:Object.fromEntries(game.levels.map(level => [level.id,levelStatus(progress,level.id)]))};
}
function notify() {
  for(const active of running.values()){
    if(active.ready && (active.epoch!==local.run_epoch ||
        !progress.levels[active.level]?.turns.some(turn=>turn.id===active.turn)))active.controller.abort();
  }
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('proof2game-progress',{detail:payload()}));
}
function transaction(operation) {
  const run = async () => {await sync(); return operation();};
  const lock = () => globalThis.navigator?.locks ? navigator.locks.request(STORE,run) : run();
  const next = serial.then(lock);
  serial = next.catch(() => {});
  return next;
}
async function persist(next, receipt) {
  next.revision = progress.revision + 1;
  next.completed = completedPrefix(next);
  if(receipt)next.recent_actions=[...next.recent_actions,{...receipt,revision:next.revision}].slice(-50);
  validateProgress(next);
  await writeProgress({...local,progress:next,generation:local.generation+1},local.generation);
  notify();
}
function availableLevel(id) {
  const level=byId.get(id);
  if(!level||levelStatus(progress,id)==='hidden')fail('This level is locked.',403,'lockedError');
  return level;
}
const saveOperations=['save_create','save_delete','save_undelete','save_load','save_import','save_recover'];
async function act(request) {
  if(!request || typeof request!=='object')fail('Invalid action.');
  const signature=await actionDigest(JSON.stringify({...request,expected_revision:undefined,request_id:undefined}));
  const id=request.request_id || crypto.randomUUID();
  if(typeof id!=='string'||id.length>100)fail('Invalid request identifier.');
  return transaction(async () => {
    const previous=progress.recent_actions.find(item=>item.id===id);
    if(previous){
      if(previous.signature!==signature)fail('Request identifier reused for a different action.',409);
      return {...payload(),...(previous.save_recovery?{save_recovery:previous.save_recovery}:{})};
    }
    if(request.expected_revision!==progress.revision)fail('Progress changed. Refresh and retry.',409,'progressChanged');
    if(saveOperations.includes(request.action))return saveAction(request,signature);
    const next=copy(progress);
    let finished=false;
    if(request.action==='language'){
      if(!bilingual||!languages.includes(request.language))fail('Unsupported language.');
      next.language=request.language;
    }else if(request.action==='understand'){
      const level=availableLevel(request.level_id);
      const record=next.levels[level.id]??=blankLevel();
      const index=request.sentence;
      if(!Number.isSafeInteger(index)||index<0||index>record.understood||index>=count(level.id)){
        fail('This sentence is not available.',409,'progressChanged');
      }
      if(index<record.understood)return payload();
      record.understood+=1;
      finished=record.understood===count(level.id);
    }else{
      fail('Unknown reading action.');
    }
    await persist(next,{id,signature});
    return {...payload(),finished};
  });
}

async function converse(request) {
  if(!request || typeof request!=='object')fail('Invalid message.');
  const id=request.request_id, levelId=request.level_id;
  if(typeof id!=='string'||!id||id.length>100)fail('Invalid request identifier.');
  if(running.has(levelId))fail('DeepSeek is answering in this level.',409,'chatBusy');
  const controller=new AbortController();
  const active={level:levelId,controller,ready:false};
  running.set(levelId,active);

  async function run() {
    const turnData=await transaction(async ()=>{
      const level=availableLevel(levelId);
      const next=copy(progress);
      const record=next.levels[levelId]??=blankLevel();
      let turn;
      if(request.retry_turn){
        turn=record.turns.at(-1);
        if(!turn||turn.id!==request.retry_turn||turn.answer!==null)fail('This question has changed.',409,'progressChanged');
        delete turn.error;
      }else{
        const known=record.turns.find(item=>item.id===id);
        if(known){
          if(known.sentence!==request.sentence||known.question!==request.question)fail('Request identifier reused.',409);
          return null;
        }
        if(typeof request.question!=='string'||!request.question.trim())fail('Enter a question.');
        if(!Number.isSafeInteger(request.sentence)||request.sentence<0||
            request.sentence>=count(levelId)||request.sentence>record.understood){
          fail('This sentence is not available.',409,'progressChanged');
        }
        turn={id,sentence:request.sentence,language:languageOf(progress),question:request.question,answer:null};
        record.turns.push(turn);
      }
      connections.requireVerified();
      active.ready=true;
      active.epoch=local.run_epoch;
      active.turn=turn.id;
      const messages=dialogueMessages(game,level,record.turns,references);
      await persist(next);
      return {messages};
    });
    if(!turnData)return payload();

    let answer, error;
    const timer=setTimeout(()=>controller.abort(),180000);
    try {
      answer=await requestDeepSeek({connections,fetcher,signal:controller.signal,model:MODEL,messages:turnData.messages});
    } catch(cause) {
      error=chatErrors.includes(cause.publicCode) ? cause.publicCode : 'chatNetwork';
    } finally {
      clearTimeout(timer);
    }
    return transaction(async ()=>{
      if(local.run_epoch!==active.epoch)return payload();
      const next=copy(progress);
      const turn=next.levels[levelId]?.turns.find(item=>item.id===active.turn);
      if(!turn||turn.answer!==null)return payload();
      if(error)turn.error=error;
      else turn.answer=answer;
      await persist(next);
      return payload();
    });
  }

  try {
    const locks=globalThis.navigator?.locks;
    return await (locks ? locks.request(STORE+':chat:'+levelId,run) : run());
  } finally {
    running.delete(levelId);
  }
}

return {
  async request(route,body) {
    if(route==='/api/action')return act(body);
    if(route==='/api/chat')return converse(body);
    return transaction(async ()=>{
      if(route==='/api/game')return payload();
      if(route==='/api/saves')return {saves:listSaves()};
      if(route==='/api/save/export')return savedEnvelope(progress,'Exported progress');
      const match=/^\/api\/saves\/([^/]+)\/download$/.exec(route);
      if(match)return readRecord(decodeURIComponent(match[1]));
      fail('Unknown browser action.',404);
    });
  },
  setKey:connections.setKey, verifyKey:connections.verify, connection:connections.snapshot,
  syncCredentials:connections.syncStorage, storageKey:STORE
};
}

export async function loadBrowserGame({fetcher=fetch,storage=localStorage,onMissingKey,onConnectionChange}={}){
  const read=async file=>{const response=await fetcher(new URL(file,location.href),{credentials:'same-origin',redirect:'error'});if(!response.ok)throw new Error('Game file could not be loaded. Reload to retry.');return new Uint8Array(await response.arrayBuffer());};
  const checksum=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const manifest=JSON.parse(new TextDecoder().decode(await read('proof2game.json')));
  if(manifest.schema!==1||manifest.launch_mode!=='browser'||!manifest.files?.['game.json']||
      !manifest.files['reading-sentences.json'])throw new Error('Unsupported browser game manifest.');
  const files={};
  const entries=Object.entries(manifest.files);
  if(entries.length>2048||entries.reduce((sum,[,item])=>sum+item.size,0)>128*1024*1024)throw new Error('Game exceeds browser package limits.');
  for(const [file] of entries){
    if(!/^(game\.json|reading-sentences\.json|snapshot\/[^?#%\\]+|translation\/zh\/[^?#%\\]+|references\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.md)$/.test(file)||
      file.split('/').some(part=>!part||part.startsWith('.')))throw new Error('Invalid game file path.');
  }
  for(let offset=0;offset<entries.length;offset+=6){
    const batch=await Promise.allSettled(entries.slice(offset,offset+6).map(async([file,record])=>{
      const bytes=await read(file);
      if(bytes.length!==record.size||await checksum(bytes)!==record.sha256)throw new Error('A game file changed. Reload after publication finishes.');
      files[file]=bytes;
    }));
    const failure=batch.find(result=>result.status==='rejected');
    if(failure)throw failure.reason;
  }
  const game=JSON.parse(new TextDecoder().decode(files['game.json']));
  if(game.id!==manifest.game_id)throw new Error('Game does not match its manifest.');
  for(const [file,hash] of Object.entries(game.snapshot_files||{}))if(!files[file]||await checksum(files[file])!==hash)throw new Error('Unverified manuscript resource.');
  const readingIndex=JSON.parse(new TextDecoder().decode(files['reading-sentences.json']));
  const references=referencePages(game,manifest,files);
  return createBrowserGame(game,readingIndex,{readingDigest:manifest.files['reading-sentences.json'].sha256,
    storage,fetcher,onMissingKey,onConnectionChange,references});
}
