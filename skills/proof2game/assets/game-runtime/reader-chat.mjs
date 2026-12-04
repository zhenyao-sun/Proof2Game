import {lookupReferenceEvidence} from './reference-evidence.mjs';

export function sentenceText(game, level, index, language = 'English') {
  const ranges = game.reading[level.id][index];
  const chinese = language === '中文';
  const source = chinese ? game.chinese.levels[level.id].text : level.component_tex;
  return source.slice(...(chinese ? ranges.zh : ranges.en)).trim();
}

function relatedPassages(game, level) {
  const ids=new Set((level.context||[]).map(item=>item.id));
  if(level.type==='proof'&&level.paired)ids.add(level.paired);
  if(level.type==='convention'){
    const statement=game.levels.find(item=>item.type==='statement'&&item.context?.some(source=>source.id===level.id));
    if(statement)ids.add(statement.id);
  }
  return game.levels.filter(item=>ids.has(item.id)).map(item=>({title:item.title,source:item.component_tex}));
}

function userMessage(game, level, turn, original) {
  const parts = [
    'Selected game-script sentence for this message (sentence '+(turn.sentence + 1)+'):\n'+original
  ];
  if (turn.language === '中文') {
    parts.push('Translation displayed for that sentence:\n'+sentenceText(game, level, turn.sentence, '中文'));
  }
  parts.push('My message about that selected sentence:\n'+turn.question);
  return {role:'user', content:parts.join('\n\n')};
}

export function dialogueMessages(game, level, turns, pages) {
  const submitted = turns.at(-1);
  const answered = turns.slice(0, -1).filter(turn => turn.answer !== null);
  const anchor = sentenceText(game, level, submitted.sentence);
  const citations = [...anchor.matchAll(/\\cite\{([^}]+)\}(?:\*\{([^}]+)\})?/g)]
    .map(match => [match[1], match[2]].filter(Boolean).join(' ')).join(' ');
  const {evidence,unavailable} = lookupReferenceEvidence(game, pages, {topic:citations}, {message:submitted.question});
  const related=relatedPassages(game,level);
  const context = {
    level_title: level.title,
    game_script: level.component_tex,
    ...(related.length ? {related_game_script:related} : {}),
    ...(evidence.length ? {reference_excerpts:evidence} : {}),
    ...(unavailable ? {reference_limit: 'The package has insufficient original text for the requested source or locator. '
      + 'Say what cannot be verified from the available excerpts. You can still explain what the game script itself says.'} : {}),
  };
  return [
    {role:'system', content:JSON.stringify(context)},
    ...answered.flatMap(turn => [
      userMessage(game, level, turn, sentenceText(game, level, turn.sentence)),
      {role:'assistant', content:turn.answer},
    ]),
    userMessage(game, level, submitted, anchor),
  ];
}

export async function requestDeepSeek({connections, fetcher, signal, model, messages}) {
  return connections.withVerifiedService('deepseek', async key => {
    const response = await fetcher('https://api.deepseek.com/chat/completions', {
      method:'POST', credentials:'omit', redirect:'error', signal,
      headers:{'Content-Type':'application/json', Authorization:'Bearer '+key},
      body:JSON.stringify({model, messages, thinking:{type:'enabled'}}),
    });
    if (!response.ok) {
      const publicCode = {401:'keyRejected', 402:'balance', 429:'rateLimited'}[response.status] || 'chatNetwork';
      throw Object.assign(new Error('DeepSeek could not reply.'), {status:response.status, publicCode});
    }
    const answer = (await response.json()).choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) {
      throw Object.assign(new Error('DeepSeek returned an empty reply.'), {publicCode:'emptyReply'});
    }
    return answer;
  }, signal, true);
}
