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

export function referencePages(game, manifest, files) {
  const index = new Map();
  const texts = game.reference_texts;
  const packed = Object.keys(manifest.files).filter(name=>name.startsWith('references/'));
  // Existing games did not distribute reference transcriptions.
  if (texts === undefined && packed.length === 0) return index;
  const references = game.references || [];
  if (!texts || typeof texts !== 'object' || Array.isArray(texts) || packed.length !== references.length ||
      Object.keys(texts).length !== references.length) throw new Error('Incomplete reference transcriptions.');
  for (const ref of references) {
    const key = ref.key;
    const entry = texts[key];
    const file = 'references/'+key+'.md';
    if (!citationKey.test(key) || key.includes('..') || index.has(key) || !entry || entry.file !== file ||
        entry.schema !== 1 || entry.method !== 'visual-page-images' ||
        entry.model !== 'gpt-6.1-terra' || entry.reasoning_effort !== 'high' ||
        !Number.isSafeInteger(ref.pages) || ref.pages < 1 || entry.pages !== ref.pages ||
        !digest.test(entry.pdf_sha256) || !digest.test(entry.sha256) ||
        !Object.hasOwn(files,file) || manifest.files[file]?.sha256 !== entry.sha256) {
      throw new Error('Unverified reference transcription: '+key);
    }
    const text = new TextDecoder('utf-8',{fatal:true}).decode(files[file]);
    const markers = [...text.matchAll(pageBoundary)];
    if (markers.length !== ref.pages || markers.some((m,i)=>Number(m[1])!==i+1) ||
        /^<!-- draft page -->[ \t]*\r?$/m.test(text)) throw new Error('Invalid reference page numbering: '+key);
    index.set(key,markers.map((marker,i)=>{
      const page = text.slice(marker.index+marker[0].length,markers[i+1]?.index).trim();
      if (!page) throw new Error('Empty reference page: '+key+' p. '+(i+1));
      const blocks = page.split(/\r?\n[ \t]*\r?\n/).filter(block=>block.trim());
      return {page:i+1,blocks};
    }));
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

export function lookupReferenceEvidence(game,pages,level,column,card,job) {
  if(job.action==='branch')return {evidence:[],unavailable:false};
  const input = job.message || '';
  const topic = column.topic || '';
  const cardText = card?.text || '';
  const manuscript = [level.component_tex || level.text,level.statement,...(level.context || []).map(c=>c.text)].join('\n');
  const references = game.references || [];
  const namedByInput = references.filter(ref=>namesReference(input,ref));
  const named = namedByInput.length ? namedByInput : references.filter(ref=>namesReference(topic,ref));
  const candidates = named.length ? named : references.filter(ref=>namesReference(cardText+'\n'+manuscript,ref));
  const inputLocators = queryLocators(input);
  const requested = inputLocators.length || namedByInput.length ? inputLocators : queryLocators(topic);
  const pageIn = text=>Number(text.match(/(?:\b(?:pdf\s+)?p(?:age)?\.?\s*|第\s*)(\d+)\b/i)?.[1] || 0);
  const explicitPage = pageIn(input) || (namedByInput.length || inputLocators.length ? 0 : pageIn(topic));
  const ranked = [];
  for (const ref of candidates) {
    const locators = requested.length ? requested : queryLocators(cardText);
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
  const unavailable=Boolean(named.length && (requested.some(label=>!citedAnchors.has(label)) ||
    (explicitPage && !evidence.length)));
  return {evidence,unavailable};
}
