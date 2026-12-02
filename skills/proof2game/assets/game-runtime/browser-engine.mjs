import {createSaveStore, saveSummary} from './save-store.mjs';
import {createConnections} from './ai-connection.mjs';
import {createLevelTree} from './level-tree.mjs';
import {MAIN, languages, newLesson, closed, tail, locate, queueCard, applyCard, prune, validLesson, completedPrefix} from './card-tree.mjs';
import {tutorTurn, generateCard} from './card-tutor.mjs';
import {referencePages} from './reference-evidence.mjs';

export function createBrowserGame(sourceGame, fullManuscript, {storage=localStorage, fetcher=fetch, onMissingKey=()=>{}, onConnectionChange=()=>{}, references=new Map()}={}) {
const game={...sourceGame};
const MODEL=game.model, EFFORT=game.reasoning_effort;
if(MODEL!=='deepseek-flash')throw new Error('The tutor requires deepseek-flash.');
const STORE='proof2game:'+location.pathname+':'+game.id+':cards-v3';

const ENGLISH = 'English';
const CHINESE = '中文';
const SAVE_FORMAT = 'proof2game-save';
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

const blankProgress = () => ({schema:3, game_id:game.id, snapshot_digest:game.snapshot_digest, language:ENGLISH,
  completed:[], levels:{}, revision:0, recent_actions:[]});
function validateProgress(value) {
  if (value?.schema !== 3) fail('Unsupported save format.',400,'unsupportedSave');
  if (value.game_id !== game.id || value.snapshot_digest !== game.snapshot_digest) fail('Save belongs to a different game snapshot.',400,'saveMismatch');
  const valid = Object.keys(value).every(k => ['schema','game_id','snapshot_digest','language','completed','levels','revision','recent_actions'].includes(k)) &&
    languages.includes(value.language) && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    value.levels && typeof value.levels === 'object' && !Array.isArray(value.levels) &&
    Object.entries(value.levels).every(([id,lesson]) => byId.has(id) && validLesson(lesson)) &&
    JSON.stringify(value.completed) === JSON.stringify(completedPrefix(value,game.levels)) &&
    Array.isArray(value.recent_actions) && value.recent_actions.length <= 50 &&
    value.recent_actions.every(a => a && typeof a.id === 'string' && typeof a.signature === 'string' && /^[0-9a-f]{64}$/.test(a.signature) &&
      Object.keys(a).every(k => ['id','signature','revision','save_recovery','job'].includes(k)));
  if (!valid) fail('Invalid card save. Current progress was preserved.',400,'invalidSave');
  return value;
}

function savedEnvelope(value,label='Manual save'){
  return {schema:3,kind:SAVE_FORMAT,game_id:game.id,snapshot_digest:game.snapshot_digest,created_at:new Date().toISOString(),label,progress:copy(value)};
}
function importProgress(value){
  if(value?.schema!==3)fail('This save format is unsupported. The original save is preserved.',400,'unsupportedSave');
  if(value?.kind!==undefined && value.kind!==SAVE_FORMAT)fail('Unknown save format.',400,'unsupportedSave');
  if(value?.kind===SAVE_FORMAT){
    if(value.schema!==3||value.game_id!==game.id||value.snapshot_digest!==game.snapshot_digest)fail('Save does not match this game snapshot.',400,'saveMismatch');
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
let prepared, serial = Promise.resolve();
function payload() {
  const result = copy(progress);
  delete result.recent_actions;
  return {game, progress:result, saves:listSaves(), connection:{...connections.snapshot(),model:MODEL,reasoning_effort:EFFORT},
    level_status:Object.fromEntries(game.levels.map(level => [level.id,levelStatus(progress,level.id)]))};
}
function notify() {
  for (const active of running.values()) {
    const job = progress.levels[active.level]?.pending[active.id];
    if (!job || job.language !== active.language || active.epoch !== local.run_epoch ||
        levelStatus(progress,active.level) === 'hidden') active.controller.abort();
  }
  if (prepared) {
    const {level, job, fingerprint} = prepared;
    const lesson = progress.levels[level.id] || newLesson();
    const {column,card} = locate(lesson,job.column,job.card);
    try {if (!column || languageOf(progress) !== job.language || levelStatus(progress,level.id) === 'hidden' ||
        (job.action === 'start' ? column.cards.length : !card || card !== tail(column) || closed(lesson,column)) ||
        tutorTurn(game,fullManuscript,level,lesson,job,progress,references).prompt !== fingerprint) discardPrepared();} catch {discardPrepared();}
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('proof2game-progress',{detail:payload()}));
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
  next.completed = completedPrefix(next,game.levels);
  if (receipt) next.recent_actions = [...next.recent_actions, {...receipt,revision:next.revision}].slice(-50);
  validateProgress(next);
  await writeProgress({...local,progress:next,generation:local.generation+1},local.generation);
  notify();
}
function discardPrepared() {
  prepared?.controller.abort();
  prepared = null;
}
function prepare(levelId,columnId = MAIN) {
  if (!connections.verified() || !byId.has(levelId) || levelStatus(progress,levelId) === 'hidden') return;
  const level = byId.get(levelId), lesson = progress.levels[levelId] || newLesson();
  const {column} = locate(lesson,columnId);
  if (!column || closed(lesson,column) || Object.values(lesson.pending).some(job => job.column === column.id)) return;
  const card = tail(column);
  if (card?.kind === 'finish') return;
  const job = {action:card ? 'advance' : 'start',column:column.id,card:card?.id || null,message:'',language:languageOf(progress)};
  let fingerprint;
  try {fingerprint = tutorTurn(game,fullManuscript,level,lesson,job,progress,references).prompt;} catch {discardPrepared();return;}
  if(!fingerprint){discardPrepared();return;}
  if (prepared?.fingerprint === fingerprint) return;
  discardPrepared();
  const controller = new AbortController();
  const answer = generateCard({prompt:fingerprint, job, original:card?.kind, model:MODEL, effort:EFFORT,
    connections, fetcher, signal:controller.signal, background:true}).catch(() => null);
  prepared = {level,job,fingerprint,controller,answer};
}
function runJob(levelId, jobId) {
  const job = progress.levels[levelId]?.pending[jobId], epoch = local.run_epoch;
  if (!job || job.error || levelStatus(progress,levelId) === 'hidden') return Promise.resolve(payload());
  const previous = running.get(jobId);
  if (previous && !previous.controller.signal.aborted && previous.language === job.language && previous.epoch === epoch) return previous.promise;
  const controller = new AbortController(), language = job.language;
  const active = {id:jobId,level:levelId,language,epoch,controller};
  running.set(jobId,active);
  const current = () => {
    const pending = progress.levels[levelId]?.pending[jobId];
    return !controller.signal.aborted && local.run_epoch === epoch && pending?.language === language &&
      !pending.error && levelStatus(progress,levelId) !== 'hidden';
  };
  async function generate() {
    await transaction(() => {});
    if (!current()) return payload();
    const level = byId.get(levelId), lesson = progress.levels[levelId];
    const {card} = locate(lesson,job.column,job.card);
    let reply;
    try {
      const turn = tutorTurn(game,fullManuscript,level,lesson,job,progress,references);
      const {prompt}=turn;
      reply=turn.reply;
      if (!reply && prepared?.fingerprint === prompt) {
        const preparation = prepared;
        prepared = null;
        const cancel = () => preparation.controller.abort();
        controller.signal.addEventListener('abort',cancel,{once:true});
        try {reply = await preparation.answer;} finally {controller.signal.removeEventListener('abort',cancel);}
      }
      if (!reply) reply = await generateCard({prompt,job,original:card?.kind,model:MODEL,effort:EFFORT,connections,fetcher,signal:controller.signal});
    } catch (error) {
      return transaction(async () => {
        if (!current()) return payload();
        const next = copy(progress);
        next.levels[levelId].pending[jobId].error = ['tutorFormat','balance','rateLimited'].includes(error.publicCode) ? error.publicCode : 'network';
        await persist(next);
        throw error;
      });
    }
    return transaction(async () => {
      if (!current()) return payload();
      const next = copy(progress), lesson = next.levels[levelId];
      const destination = applyCard(lesson,lesson.pending[jobId],reply);
      await persist(next);
      return {...payload(),destination};
    });
  }
  const execute = () => globalThis.navigator?.locks ? navigator.locks.request(STORE+':job:'+jobId,generate) : generate();
  active.promise = execute().then(result => {
    if (!result.destination && language !== languageOf(progress) && local.run_epoch === epoch) {
      const lesson = progress.levels[levelId];
      if (lesson?.pending[jobId] && !lesson.pending[jobId].error) return runJob(levelId,jobId);
      const column = lesson?.columns[job.action === 'branch' ? jobId : job.column];
      const index = column?.cards.findIndex(card => card.id === job.card);
      const card = job.action === 'branch' || job.action === 'start' ? column?.cards[0] :
        job.action === 'rewrite' ? column?.cards[index] : index >= 0 ? column?.cards[index+1] : null;
      if (card) return {...result,destination:{column:column.id,card:card.id}};
    }
    return result;
  }).finally(() => {if (running.get(jobId) === active) running.delete(jobId);});
  return active.promise;
}
function resume() {
  for (const [level,lesson] of Object.entries(progress.levels)) {
    if (levelStatus(progress,level) === 'hidden') continue;
    for (const job of Object.values(lesson.pending)) if (!job.error) runJob(level,job.id).catch(() => {});
  }
}
async function act(request) {
  if (!request || typeof request !== 'object') fail('Invalid action.');
  const signature = await actionDigest(JSON.stringify({...request,expected_revision:undefined,request_id:undefined}));
  const id = request.request_id || crypto.randomUUID();
  if (typeof id !== 'string' || id.length > 100) fail('Invalid request identifier.');
  let ticket, revisit = false;
  const initial = await transaction(async () => {
    const previous = progress.recent_actions.find(item => item.id === id);
    if (previous) {
      if (previous.signature !== signature) fail('Request identifier reused for a different action.',409);
      if (previous.job) ticket = previous.job;
      return {...payload(),...(previous.save_recovery ? {save_recovery:previous.save_recovery} : {})};
    }
    if (request.expected_revision !== progress.revision) fail('Progress changed. Refresh and retry.',409,'progressChanged');
    const action = request.action;
    if (['save_create','save_delete','save_undelete','save_load','save_import','save_recover'].includes(action)) {
      const result = await saveAction(request,signature);
      revisit = ['save_load','save_import','save_recover'].includes(action);
      return result;
    }
    const next = copy(progress);
    if (action === 'language') {
      if (!bilingual || !languages.includes(request.language)) fail('Unsupported language.');
      next.language = request.language;
      for (const lesson of Object.values(next.levels)) for (const job of Object.values(lesson.pending)) {
        job.language = next.language;
      }
      revisit = true;
    } else {
      const levelId = request.level_id, level = byId.get(levelId);
      if (!level || levelStatus(progress,levelId) === 'hidden') fail('This level is locked.',403,'lockedError');
      connections.requireVerified();
      const lesson = next.levels[levelId] ||= newLesson();
      const {column,card} = locate(lesson,request.column || MAIN,request.card);
      if (!column) fail('This column was removed.',409,'progressChanged');
      let queued, destination, finished;
      if (action === 'visit') {
        if (lesson.active_column === column.id && progress.levels[levelId]) return payload();
        lesson.active_column = column.id;
      } else if (action === 'understand_all') {
        lesson.completion ||= 'original'; finished = 'level';
      } else if (action === 'delete') {
        if (!card) fail('This card was removed.',409,'progressChanged');
        destination = prune(lesson,column,card);
        if (!lesson.columns[MAIN].cards.length) queued = queueCard(lesson,'start',lesson.columns[MAIN],null,'',languageOf(next));
      } else if (action === 'retry') {
        queued = lesson.pending[request.job];
        if (!queued) return payload();
        if (queued.error) queued.error = null;
      } else if (action === 'start' || action === 'advance' || action === 'rewrite' || action === 'branch') {
        if (action === 'start') {
          if (column.id !== MAIN || column.cards.length) return payload();
        } else if (!card || action !== 'branch' && (card !== tail(column) || closed(lesson,column))) {
          fail('This card action is no longer available.',409,'progressChanged');
        }
        const message = typeof request.message === 'string' ? request.message.trim() : '';
        let replaced;
        if (request.replace_job) {
          replaced = Object.hasOwn(lesson.pending,request.replace_job) && lesson.pending[request.replace_job];
          if (!replaced?.error || !['branch','rewrite'].includes(action) || replaced.action !== action ||
              replaced.column !== column.id || replaced.card !== card?.id) fail('Submitted input changed.',409,'progressChanged');
          delete lesson.pending[replaced.id];
        }
        if (['rewrite','branch'].includes(action) && (!message || message.length > 20000)) fail('Enter a topic or feedback.');
        if (action === 'advance' && card.kind === 'finish') {
          card.understood = true;
          if (column.id === MAIN) {lesson.completion = 'card'; finished = 'level';}
          else {finished = 'branch'; destination = column.origin; lesson.active_column = destination.column;}
        } else {
          const existing = ['start','advance'].includes(action) && Object.values(lesson.pending).find(j => j.action === action && j.column === column.id && j.card === (card?.id || null));
          queued = existing || queueCard(lesson,action,column,card,message,languageOf(next));
          if (existing?.error) queued.error = null;
          if (replaced && action === 'branch') queued.order = replaced.order;
        }
      } else fail('Unknown card action.');
      if (queued) ticket = {level:levelId,id:queued.id};
      await persist(next,{id,signature,...(ticket ? {job:ticket} : {})});
      if (action === 'delete' && ticket) {revisit = true; ticket = null;}
      return {...payload(),destination,finished};
    }
    await persist(next,{id,signature});
    return payload();
  });
  if (revisit) resume();
  return ticket ? runJob(ticket.level,ticket.id) : initial;
}
return {
  async request(route,body) {
    if (route === '/api/action') return act(body);
    return transaction(async () => {
      if (route === '/api/game') return payload();
      if (route === '/api/saves') return {saves:listSaves()};
      if (route === '/api/save/export') return savedEnvelope(progress,'Exported progress');
      const match = /^\/api\/saves\/([^/]+)\/download$/.exec(route);
      if (match) return readRecord(decodeURIComponent(match[1]));
      fail('Unknown browser action.',404);
    });
  },
  prepare, resume, setKey:connections.setKey, verifyKey:connections.verify, connection:connections.snapshot,
  syncCredentials:connections.syncStorage, storageKey:STORE
};
}

export async function loadBrowserGame({fetcher=fetch,storage=localStorage,onMissingKey,onConnectionChange}={}){
  const read=async file=>{const response=await fetcher(new URL(file,location.href),{credentials:'same-origin',redirect:'error'});if(!response.ok)throw new Error('Game file could not be loaded. Reload to retry.');return new Uint8Array(await response.arrayBuffer());};
  const checksum=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const manifest=JSON.parse(new TextDecoder().decode(await read('proof2game.json')));
  if(manifest.schema!==1||manifest.launch_mode!=='browser'||!manifest.files?.['game.json'])throw new Error('Unsupported browser game manifest.');
  const files={};
  const entries=Object.entries(manifest.files);
  if(entries.length>2048||entries.reduce((sum,[,item])=>sum+item.size,0)>128*1024*1024)throw new Error('Game exceeds browser package limits.');
  for(const [file] of entries){
    if(!/^(game\.json|snapshot\/[^?#%\\]+|translation\/zh\/[^?#%\\]+|references\/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\.md)$/.test(file)||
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
  const manuscript=game.manuscript.files.map(file=>/\.(tex|sty|cls|def|cfg|clo|txt|md|bib)$/i.test(file)?{file,text:new TextDecoder().decode(files[file])}:{file,binary_resource:true});
  const references=referencePages(game,manifest,files);
  return createBrowserGame(game,manuscript,{storage,fetcher,onMissingKey,onConnectionChange,references});
}
