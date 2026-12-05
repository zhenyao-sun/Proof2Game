const pageBoundary = /^<!-- page: ([1-9]\d*) -->[ \t]*\r?$/gm;
const digest = /^[a-f0-9]{64}$/;
const citationKey = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const kindNames = {
  theorem:'theorem', lemma:'lemma', proposition:'proposition', definition:'definition',
  corollary:'corollary', remark:'remark', equation:'equation', section:'section',
  定理:'theorem', 引理:'lemma', 命题:'proposition', 定义:'definition', 推论:'corollary',
  注:'remark', 公式:'equation', 式:'equation', 节:'section', '§':'section',
};
const locator = new RegExp(
  '(?<![a-z])('+Object.keys(kindNames).join('|')+')\\s*[（(]?\\s*([a-z]?\\d+(?:\\.\\d+)*[a-z]?|[a-z])\\b',
  'gi'
);

function namedLocators(text, atStart=false) {
  return [...text.matchAll(locator)].filter(m=>(!atStart || m.index===0) && !/^[a-z]$/.test(m[2]))
    .map(m=>kindNames[m[1].toLowerCase()]+' '+m[2].toLowerCase());
}

function queryLocators(text) {
  const named = namedLocators(text);
  const numbers = new Set(named.map(label=>label.split(' ')[1]));
  const equations = [...text.matchAll(/(?<![a-z0-9_\\])[（(]([a-z]?\d+(?:\.\d+)+[a-z]?)[）)]/gi)]
    .map(m=>m[1].toLowerCase()).filter(number=>!numbers.has(number)).map(number=>'equation '+number);
  return [...new Set([...named,...equations])];
}

function selectedPages(ref, plan) {
  const validPages = numbers => Array.isArray(numbers) && numbers.every((page, i)=>Number.isSafeInteger(page)
    && page >= 1 && page <= ref.pages && (!i || page > numbers[i - 1]));
  if (!plan || !validPages(plan.context_pages) || !validPages(plan.link_only_pages)) {
    throw new Error('Invalid reference page plan: '+ref.key);
  }
  const cited = [...new Set((ref.locations || []).flatMap(loc=>loc.physical_pages || [loc.page]))].sort((a,b)=>a-b);
  const relevant = new Set([...cited,...plan.context_pages]);
  if (!cited.length || !validPages(cited) || plan.link_only_pages.some(page=>!relevant.has(page))) {
    throw new Error('Invalid physical citation pages: '+ref.key);
  }
  return [...relevant].filter(page=>!plan.link_only_pages.includes(page)).sort((a,b)=>a-b);
}

export function referencePages(game, manifest, files) {
  const index = new Map();
  const texts = game.reference_texts ?? {};
  const plans = game.reference_page_plans;
  const fragments = game.reference_transcription === 'cited-fragments';
  const packed = Object.keys(manifest.files).filter(name=>name.startsWith('references/'));
  // Existing games did not distribute reference transcriptions.
  if (plans === undefined && game.reference_texts === undefined && packed.length === 0) return index;
  const references = game.references || [];
  if (typeof texts !== 'object' || Array.isArray(texts) ||
      (plans === undefined && (packed.length !== references.length ||
        Object.keys(texts).length !== references.length)) ||
      (plans !== undefined && (!plans || typeof plans !== 'object' || Array.isArray(plans) ||
        Object.keys(plans).length !== references.length))) throw new Error('Incomplete reference transcriptions.');
  const seen = new Set();
  for (const ref of references) {
    const key = ref.key;
    if (!citationKey.test(key) || key.includes('..') || seen.has(key) ||
        !Number.isSafeInteger(ref.pages) || ref.pages < 1) {
      throw new Error('Invalid reference metadata: '+key);
    }
    seen.add(key);
    if (plans !== undefined && !Object.hasOwn(plans,key)) throw new Error('Missing reference page plan: '+key);
    const selected = plans === undefined ? null : selectedPages(ref, plans[key]);
    const entry = texts[key];
    const file = 'references/'+key+'.md';
    if (selected && !selected.length) {
      if (Object.hasOwn(texts,key) || Object.hasOwn(files,file)) throw new Error('Link-only reference has text: '+key);
      continue;
    }
    const validWorker = fragments ? entry?.schema === 3 && entry.scope === 'cited-fragments' &&
      typeof entry.model === 'string' && entry.model.trim() &&
      typeof entry.reasoning_effort === 'string' && entry.reasoning_effort.trim() &&
      entry.selection && Object.keys(entry.selection).length === selected?.length &&
      selected.every(page=>Array.isArray(entry.selection[page]) && entry.selection[page].length &&
        entry.selection[page].every(label=>typeof label === 'string' && label.trim())) :
      entry?.schema === (selected ? 2 : 1) && entry.model === 'gpt-6.1-terra' &&
      entry.reasoning_effort === 'high';
    if (!Object.hasOwn(texts,key) || !entry || entry.file !== file || !validWorker ||
        entry.method !== 'visual-page-images' ||
        entry.pages !== ref.pages || (selected && (!Array.isArray(entry.physical_pages) ||
          entry.physical_pages.length !== selected.length ||
          selected.some((page,i)=>page !== entry.physical_pages[i]))) ||
        !digest.test(entry.pdf_sha256) || !digest.test(entry.sha256) ||
        !Object.hasOwn(files,file) || manifest.files[file]?.sha256 !== entry.sha256) {
      throw new Error('Unverified reference transcription: '+key);
    }
    const text = new TextDecoder('utf-8',{fatal:true}).decode(files[file]);
    const markers = [...text.matchAll(pageBoundary)];
    if (markers.length !== (selected?.length ?? ref.pages) ||
        markers.some((m,i)=>Number(m[1]) !== (selected?.[i] ?? i+1)) ||
        (selected && text.slice(0,markers[0].index).trim()) ||
        /^<!-- draft page -->[ \t]*\r?$/m.test(text)) throw new Error('Invalid reference page numbering: '+key);
    index.set(key,markers.map((marker,i)=>{
      const physicalPage = Number(marker[1]);
      const page = text.slice(marker.index+marker[0].length,markers[i+1]?.index).trim();
      if (!page) throw new Error('Empty reference page: '+key+' p. '+physicalPage);
      const blocks = page.split(/\r?\n[ \t]*\r?\n/).filter(block=>block.trim());
      return {page:physicalPage,blocks};
    }));
  }
  if (index.size !== packed.length || index.size !== Object.keys(texts).length) {
    throw new Error('Unexpected reference transcriptions.');
  }
  return index;
}

function namesReference(text,ref) {
  return [ref.key,...(ref.aliases || []),ref.title,ref.version].filter(Boolean).some(name=>{
    const escaped = name.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&');
    return new RegExp('(?<![a-z0-9_])'+escaped+'(?![a-z0-9_])','i').test(text);
  });
}

function contentLocators(block) {
  const headings = block.split('\n').flatMap(line=>{
    const section=line.match(/^#{1,6}\s+(\d+(?:\.\d+)*)(?:[.\s]|$)/);
    return section ? ['section '+section[1]] :
      namedLocators(line.trim().replace(/^(?:#{1,6}\s+|[*_]{1,3})/,''),true);
  });
  const formulas = [...block.matchAll(/\\tag\{([a-z]?\d+(?:\.\d+)*[a-z]?)\}|^\s*\(([a-z]?\d+(?:\.\d+)*[a-z]?)\)\s*$/gmi)]
    .map(m=>'equation '+(m[1] || m[2]).toLowerCase());
  return [...headings,...formulas];
}

const safeBlock = block => !/\[unclear\]|^<!-- blank page -->$/im.test(block);

export function lookupReferenceEvidence(game,pages,column,job) {
  if(job.action==='branch')return {evidence:[],unavailable:false};
  const input = job.message || '';
  const topic = column.topic || '';
  const references = game.references || [];
  const namedByInput = references.filter(ref=>namesReference(input,ref));
  const named = namedByInput.length ? namedByInput : references.filter(ref=>namesReference(topic,ref));
  if (!named.length) return {evidence:[],unavailable:false};
  const inputLocators = queryLocators(input);
  const requested = inputLocators.length || namedByInput.length ? inputLocators : queryLocators(topic);
  const pageIn = text=>Number(text.match(/(?:\b(?:pdf\s+)?p(?:age)?\.?\s*|第\s*)(\d+)\b/i)?.[1] || 0);
  const explicitPage = pageIn(input) || (namedByInput.length || inputLocators.length ? 0 : pageIn(topic));
  const ranked = [];
  for (const ref of named) {
    const locators = requested;
    const defaultPages = new Set((ref.locations || []).flatMap(loc=>loc.physical_pages || [loc.page]));
    const knownPages = new Set((ref.locations || []).filter(loc=>queryLocators(loc.label).some(label=>locators.includes(label)))
      .flatMap(loc=>loc.physical_pages || [loc.page]));
    for (const {page,blocks} of pages.get(ref.key) || []) {
      if (explicitPage && page !== explicitPage) continue;
      const match = blocks.findIndex(block=>safeBlock(block) && contentLocators(block).some(label=>locators.includes(label)));
      if (requested.length && match < 0 && !knownPages.has(page) && !explicitPage) continue;
      const score = explicitPage ? 120 : match >= 0 ? (knownPages.has(page) ? 100 : 80) : knownPages.has(page) ? 60 :
        page === ref.default_page ? 20 : defaultPages.has(page) ? 10 : named.length && page === 1 ? 5 : 0;
      if (!score) continue;
      // Start at the exact statement when found and keep following blocks intact.
      const first = match < 0 ? 0 : match;
      let text = '';
      for (const block of blocks.slice(first)) {
        const passage = safeBlock(block) ? block : text ? '[OCR passage omitted because it could not be read]' : '';
        if (!passage) continue;
        const addition = text ? '\n\n'+passage : passage;
        if (text.length+addition.length > 5000) break;
        text += addition;
      }
      if (text) ranked.push({score,evidence:{key:ref.key,version:ref.version,page,text}});
    }
  }
  const maximum = requested.length || explicitPage ? 3 : 1;
  const evidence=ranked.sort((a,b)=>b.score-a.score).slice(0,maximum).map(item=>item.evidence);
  const citedAnchors=new Set(evidence.flatMap(item=>contentLocators(item.text)));
  const unavailable = !evidence.length || requested.some(label=>!citedAnchors.has(label)) ||
    (Boolean(explicitPage) && named.some(ref=>!evidence.some(item=>item.key===ref.key)));
  return {evidence,unavailable};
}
