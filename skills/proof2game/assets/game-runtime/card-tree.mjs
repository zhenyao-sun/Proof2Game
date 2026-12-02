// A card keeps its identity when the tutor rewrites it. Origins point to cards,
// while the order of cards within a column defines its downward continuation.
export const MAIN = 'main';
export const languages = ['English', '中文'];
const id = () => crypto.randomUUID();
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, maximum = 30000) => typeof value === 'string' && value.trim().length > 0 && value.length <= maximum;
const identifier = value => text(value, 128) && !['__proto__','constructor','prototype'].includes(value);
const validKeys = (value, names) => object(value) && Object.keys(value).every(key => names.includes(key));
const kinds = ['opening','goal','step','finish'];
const operations = ['start','advance','branch','rewrite'];

export function newLesson() {
  return {active_column:MAIN, completion:null, next_order:1, pending:{}, columns:{
    [MAIN]:{id:MAIN, origin:null, order:0, topic:'', cards:[]}
  }};
}
export const tail = column => column?.cards.at(-1);
export function closed(lesson, column) {
  return tail(column)?.kind === 'finish' && tail(column).understood;
}
export function directBranches(lesson, column, nearestFirst = false) {
  const rows = new Map(column.cards.map((card, index) => [card.id, index]));
  return Object.values(lesson.columns).filter(child => child.origin?.column === column.id)
    .sort((a, b) => (rows.get(a.origin.card) - rows.get(b.origin.card)) * (nearestFirst ? -1 : 1) || a.order - b.order);
}
// Keep each subtree contiguous, with lower origins nearest the parent.
export function planarColumns(lesson) {
  const order = [], stack = [lesson.columns[MAIN]];
  while (stack.length) {
    const column = stack.pop();
    order.push(column.id);
    stack.push(...directBranches(lesson, column, true).reverse());
  }
  return order;
}
export function locate(lesson, columnId, cardId) {
  const column = Object.hasOwn(lesson.columns, columnId) && lesson.columns[columnId];
  const card = column?.cards?.find(item => item.id === cardId);
  return {column, card};
}
export function queueCard(lesson, action, column, card, message, language) {
  const job = {id:id(), action, column:column.id, card:card?.id || null, message:message || '',
    language, order:action === 'branch' ? lesson.next_order++ : 0, error:null};
  lesson.pending[job.id] = job;
  if (action === 'advance') card.understood = true;
  if (action === 'rewrite') {
    card.feedback.push({id:job.id, text:message, language});
    for (const other of Object.values(lesson.pending)) {
      if (other.id !== job.id && other.card === card.id && ['advance','rewrite'].includes(other.action)) delete lesson.pending[other.id];
    }
  }
  return job;
}
export function applyCard(lesson, job, reply) {
  const {column, card} = locate(lesson, job.column, job.card);
  const next = {id:id(), kind:reply.kind, text:reply.text, language:job.language, understood:false, feedback:[]};
  let destination;
  if (job.action === 'branch') {
    const child = {id:job.id, origin:{column:column.id, card:card.id}, order:job.order, topic:job.message, cards:[next]};
    lesson.columns[child.id] = child;
    destination = {column:child.id, card:next.id};
  } else if (job.action === 'rewrite') {
    // Attached branches survive. Uncommitted generations that read the old text do not.
    for (const other of Object.values(lesson.pending)) if (other.card === card.id) delete lesson.pending[other.id];
    Object.assign(card, {kind:next.kind, text:next.text, language:job.language, understood:false});
    destination = {column:column.id, card:card.id};
  } else {
    column.cards.push(next);
    destination = {column:column.id, card:next.id};
  }
  delete lesson.pending[job.id];
  return destination;
}
export function prune(lesson, column, card) {
  const removedCards = new Set(column.cards.splice(column.cards.indexOf(card)).map(item => item.id));
  const children = new Map();
  for (const child of Object.values(lesson.columns)) {
    if (!child.origin) continue;
    if (!children.has(child.origin.card)) children.set(child.origin.card, []);
    children.get(child.origin.card).push(child);
  }
  // Set iteration visits newly added descendants without a recursion/depth limit.
  for (const origin of removedCards) for (const child of children.get(origin) || []) {
    for (const item of child.cards) removedCards.add(item.id);
    delete lesson.columns[child.id];
  }
  const previous = tail(column);
  if (previous) previous.understood = false;
  let destination = {column:column.id, card:previous?.id || null};
  if (column.id === MAIN) lesson.completion = null;
  else if (!previous) {delete lesson.columns[column.id]; destination = column.origin;}
  for (const job of Object.values(lesson.pending)) {
    if (!lesson.columns[job.column] || removedCards.has(job.card) ||
        (previous && previous.id === job.card && job.action !== 'branch')) delete lesson.pending[job.id];
  }
  if (!lesson.columns[lesson.active_column]) lesson.active_column = destination.column;
  return destination;
}

export function completedPrefix(progress, levels) {
  const completed = [];
  for (const level of levels) {
    if (!progress.levels[level.id]?.completion) break;
    completed.push(level.id);
  }
  return completed;
}

export function validLesson(lesson) {
  if (!validKeys(lesson,['active_column','completion','next_order','pending','columns']) ||
      ![null,'original','card'].includes(lesson.completion) || !Number.isSafeInteger(lesson.next_order) ||
      lesson.next_order < 1 || !object(lesson.columns) || !object(lesson.pending) ||
      !Object.hasOwn(lesson.columns,MAIN) || !Object.hasOwn(lesson.columns,lesson.active_column)) return false;
  const cards = new Set(), orders = new Set();
  for (const [key,column] of Object.entries(lesson.columns)) {
    if (!identifier(key) || !validKeys(column,['id','origin','order','topic','cards']) || column.id !== key ||
        !Array.isArray(column.cards) || !Number.isSafeInteger(column.order)) return false;
    if (key === MAIN) {
      if (column.origin !== null || column.order !== 0 || column.topic !== '') return false;
    } else if (!validKeys(column.origin,['column','card']) || !identifier(column.origin.column) || !identifier(column.origin.card) ||
        !text(column.topic) || !column.cards.length || column.order < 1 || column.order >= lesson.next_order || orders.has(column.order)) return false;
    orders.add(column.order);
    for (const [index,card] of column.cards.entries()) {
      if (!validKeys(card,['id','kind','text','language','understood','feedback']) || !identifier(card.id) || cards.has(card.id) ||
          !kinds.includes(card.kind) || !text(card.text) || !languages.includes(card.language) || typeof card.understood !== 'boolean' ||
          !Array.isArray(card.feedback) || card.feedback.some(f => !validKeys(f,['id','text','language']) || !identifier(f.id) || !text(f.text) || !languages.includes(f.language))) return false;
      if (!index && card.kind !== (key === MAIN ? 'opening' : 'goal') ||
          index && ['opening','goal'].includes(card.kind) ||
          index < column.cards.length - 1 && (!card.understood || card.kind === 'finish')) return false;
      cards.add(card.id);
    }
  }
  for (const column of Object.values(lesson.columns)) {
    if (column.origin && !locate(lesson,column.origin.column,column.origin.card).card) return false;
  }
  // Every non-root column has one incoming edge. Disconnected cycles cannot be reached from main.
  if (planarColumns(lesson).length !== Object.keys(lesson.columns).length) return false;
  const mainTail = tail(lesson.columns[MAIN]);
  if (lesson.completion === 'card' && !(mainTail?.kind === 'finish' && mainTail.understood)) return false;
  if (mainTail?.kind === 'finish' && mainTail.understood && !lesson.completion) return false;
  for (const [key,job] of Object.entries(lesson.pending)) {
    if (!validKeys(job,['id','action','column','card','message','language','order','error']) || !identifier(key) || key !== job.id ||
        !operations.includes(job.action) || !languages.includes(job.language) || ![null,'network','balance','rateLimited','tutorFormat'].includes(job.error)) return false;
    const {column,card} = locate(lesson,job.column,job.card);
    if (!column || (job.action === 'start' ? (column.id !== MAIN || column.cards.length || job.card !== null) : !card)) return false;
    if (['advance','rewrite'].includes(job.action) && card !== tail(column)) return false;
    if (job.action === 'advance' && (!card.understood || card.kind === 'finish')) return false;
    if (['branch','rewrite'].includes(job.action) ? !text(job.message) : job.message !== '') return false;
    if (job.action === 'branch') {
      if (!Number.isSafeInteger(job.order) || job.order < 1 || job.order >= lesson.next_order || orders.has(job.order)) return false;
      orders.add(job.order);
    } else if (job.order !== 0) return false;
  }
  return true;
}
