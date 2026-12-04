import {sentenceText} from './reader-chat.mjs';

const english={
  understand:'I understand', understood:'Understood', finish:'I understand this level', ask:'Ask DeepSeek',
  prompt:'What is unclear in this sentence?', empty:'Choose a sentence to ask about.', quote:'Original sentence',
  map:'Back to map', reading:'Back to sentence', reference:'Back from reference',
  speaking:'DeepSeek is replying…', send:'Send', user:'You', source:n=>'Sentence '+n,
  pending:'Reply unfinished. You can retry.', chatNetwork:'DeepSeek could not reply. You can retry.',
  emptyReply:'DeepSeek returned an empty reply.', keyRejected:'Verify your DeepSeek key to retry.',
};
const chinese={
  understand:'理解', understood:'已理解', finish:'我已理解本关', ask:'提问',
  prompt:'这句哪里不理解？', empty:'从你想问的原句打开会话。', quote:'原句',
  map:'返回关卡地图', reading:'返回原句', reference:'返回引用来源',
  speaking:'DeepSeek 正在回复…', send:'发送', user:'你', source:n=>'第 '+n+' 句',
  pending:'回复尚未完成，可以重试。', chatNetwork:'DeepSeek 暂时未能回复，可以重试。',
  emptyReply:'DeepSeek 返回了空消息。', keyRejected:'请重新验证 DeepSeek 密钥后重试。',
};

export function createReaderView({$, engine, state, level, setLevel, accept, t, element, levelStatus, language,
  notice, renderRich, renderOriginal, renderLevelHeading, focusReference, scheduleEquationCheck, flyToUnlockedHouse}) {
  const dialog=$('level-dialog'), scroll=$('reader-scroll'), list=$('reader-sentences');
  const panel=$('reader-chat'), messages=$('reader-messages'), input=$('reader-message');
  const form=$('reader-form'), quote=$('reader-quote-text'), quoteToggle=$('reader-quote-toggle');
  const views=new Map(), sending=new Set(), advancing=new Set();
  let reference=null, rowKey, messageKey, messageLevel, quoteKey, headingKey, sourceKey;
  let equationOffset=0, composing=false;
  const labels=()=>language()==='中文'?chinese:english;
  const words=key=>labels()[key]??t(key);
  const current=()=>state().game.levels.find(item=>item.id===level());
  const record=id=>state().progress.levels[id]||{understood:0,turns:[]};
  function view(id=level()){
    if(!views.has(id))views.set(id,{offset:null,chat:false,quote:null,draft:''});
    return views.get(id);
  }
  function remember(){
    if(dialog.open&&level()&&scroll.getClientRects().length)view().offset=scroll.scrollTop;
  }
  function scrollToSentence(index, focus=false){
    const item=list.children[index];
    if(!item||!scroll.getClientRects().length)return;
    scroll.scrollTop+=item.getBoundingClientRect().top-scroll.getBoundingClientRect().top-12;
    if(focus)item.querySelector('.reader-question')?.focus({preventScroll:true});
    view().offset=scroll.scrollTop;
  }
  function restoreScroll(){
    const v=view();
    if(v.offset!==null)scroll.scrollTop=v.offset;
    else if(record(level()).understood)scrollToSentence(Math.min(list.children.length-1,record(level()).understood));
  }
  function button(text,cls){
    const node=element('button',cls,text);
    node.type='button';
    return node;
  }
  function renderSentences(item,v,saved){
    const game=state().game, id=item.id, lang=language(), total=game.reading[id].length;
    const key=id+'/'+lang, shown=Math.min(total,saved.understood+1);
    if(rowKey!==key||list.children.length>shown){
      list.replaceChildren();
      equationOffset=0;
      rowKey=key;
    }
    for(let index=list.children.length;index<shown;index++){
      const slot=element('li','reader-sentence');
      slot.dataset.sentence=String(index);
      const source=element('div','reader-sentence-text math-content');
      source.lang=lang==='中文'?'zh-CN':'en';
      equationOffset=renderRich(source,sentenceText(game,item,index,lang),{levelId:id,equationOffset,anchors:false});
      const actions=element('div','reader-sentence-actions');
      const question=button('?','reader-question');
      question.title=words('ask');
      question.setAttribute('aria-label',question.title);
      actions.append(question,button('✓','reader-understand'));
      slot.append(source,actions);
      list.append(slot);
    }
    for(const [index,slot] of [...list.children].entries()){
      const understood=index<saved.understood;
      slot.dataset.current=String(!understood);
      slot.dataset.question=String(v.chat&&v.quote===index);
      const advance=slot.querySelector('.reader-understand');
      advance.title=words(understood?'understood':index===total-1?'finish':'understand');
      advance.setAttribute('aria-label',advance.title);
      advance.dataset.understood=String(understood);
      advance.disabled=understood ? index===total-1 : advancing.has(id);
    }
  }
  function setQuote(index,item){
    const key=item.id+'/'+index+'/'+language();
    if(quoteKey===key)return;
    quoteKey=key;
    quoteToggle.setAttribute('aria-expanded','false');
    renderRich(quote,sentenceText(state().game,item,index,language()),{macroLevelId:item.id});
  }
  function returnToSentence(index=view().quote){
    if(!level())return;
    view().chat=false;
    input.blur();
    render();
    if(index!==null)scrollToSentence(index,true);
  }
  function renderConversation(item,v,saved){
    const active=sending.has(item.id), turns=saved.turns;
    const key=JSON.stringify([item.id,language(),active,v.chat,turns]);
    if(messageKey!==key){
      const atEnd=messages.scrollHeight-messages.scrollTop-messages.clientHeight<72;
      const switched=messageLevel!==item.id;
      messages.replaceChildren();
      if(!turns.length&&!v.chat)messages.append(element('p','reader-empty',words('empty')));
      for(const turn of turns){
        const user=element('article','reader-message reader-message-user');
        const about=button(labels().source(turn.sentence+1),'reader-message-source');
        about.addEventListener('click',()=>returnToSentence(turn.sentence));
        const body=element('div','reader-message-body math-content');
        renderRich(body,turn.question,{macroLevelId:item.id,preserveLines:true});
        user.append(element('p','reader-message-person',words('user')),about,body);
        if(turn.answer===null){
          const newest=turn===turns.at(-1);
          if(turn.error||!active||!newest){
            user.append(element('p','reader-message-error',words(turn.error||'pending')));
            if(newest&&!active){
              const retry=button(t('retry'),'plain-button reader-retry');
              retry.addEventListener('click',()=>send(item.id,{retry_turn:turn.id}));
              user.append(retry);
            }
          }
        }
        messages.append(user);
        if(turn.answer!==null){
          const reply=element('article','reader-message');
          const text=element('div','reader-message-body math-content');
          renderRich(text,turn.answer,{macroLevelId:item.id,preserveLines:true});
          reply.append(element('p','reader-message-person','DeepSeek'),text);
          messages.append(reply);
        }
      }
      if(atEnd||active||switched)messages.scrollTop=messages.scrollHeight;
      messageKey=key;
      messageLevel=item.id;
    }
    notice('reader-chat-status',active?words('speaking'):'');
    $('reader-hide-chat').hidden=!v.chat;
    form.hidden=!v.chat;
    if(v.chat){
      setQuote(v.quote,item);
      if(input.value!==v.draft)input.value=v.draft;
      $('reader-send').disabled=active||composing||!v.draft.trim();
    }
  }
  function render(){
    if(!dialog.open||!level()||!state())return;
    const item=current(), v=view(), saved=record(item.id), key=item.id+'/'+language();
    dialog.dataset.panel=reference?'content':v.chat?'chat':'reading';
    $('component-panel').hidden=!reference;
    $('reader-reading').hidden=Boolean(reference);
    panel.hidden=Boolean(reference);
    const back=$('reader-back');
    const backLabel=words(reference?'reference':v.chat&&window.innerWidth<=760?'reading':'map');
    back.title=backLabel;
    back.setAttribute('aria-label',backLabel);
    if(headingKey!==key){renderLevelHeading(item);headingKey=key;}
    if(reference){
      if(sourceKey!==key){renderOriginal(item);sourceKey=key;}
    }else{
      renderSentences(item,v,saved);
      renderConversation(item,v,saved);
      input.placeholder=words('prompt');
      $('reader-prompt').textContent=words('prompt');
      $('reader-send').title=words('send');
      $('reader-send').setAttribute('aria-label',words('send'));
      $('reader-hide-chat').setAttribute('aria-label',words('reading'));
      quoteToggle.textContent=words('quote');
    }
    scheduleEquationCheck();
  }
  function showConversation(index){
    remember();
    const v=view();
    v.quote=index;
    v.chat=true;
    messageKey=undefined;
    notice('level-error','');
    render();
    messages.scrollTop=messages.scrollHeight;
    input.focus({preventScroll:true});
  }
  async function advance(index){
    const id=level(), saved=record(id);
    if(index<saved.understood){scrollToSentence(index+1);return;}
    if(advancing.has(id))return;
    advancing.add(id);
    notice('level-error','');
    render();
    try{
      const body={action:'understand',level_id:id,sentence:index,request_id:crypto.randomUUID()};
      let result;
      try{result=await engine.request('/api/action',{...body,expected_revision:state().progress.revision});}
      catch(error){
        if(error.status!==409)throw error;
        accept(await engine.request('/api/game'));
        result=await engine.request('/api/action',{...body,expected_revision:state().progress.revision});
      }
      accept(result);
      if(level()!==id||!dialog.open)return;
      if(result.finished||state().level_status[id]==='complete'){close();flyToUnlockedHouse(id);}
      else scrollToSentence(index+1);
    }catch(error){
      if(level()===id)notice('level-error',error.publicCode?words(error.publicCode):error.message);
    }finally{
      advancing.delete(id);
      render();
    }
  }
  async function send(id,content){
    if(sending.has(id)||!dialog.open||id!==level())return;
    if(!engine.connection().authenticated){
      window.openProof2GameConnection({whenReady:()=>send(id,content)});
      return;
    }
    sending.add(id);
    const v=view(id);
    if(content.question===v.draft)v.draft='';
    notice('level-error','');
    render();
    try{
      accept(await engine.request('/api/chat',{...content,level_id:id,request_id:crypto.randomUUID()}));
    }catch(error){
      if(content.question&&!v.draft)v.draft=content.question;
      if(level()===id)notice('level-error',error.publicCode?words(error.publicCode):error.message);
    }finally{
      sending.delete(id);
      render();
    }
  }
  function open(id,options={}){
    if(!levelStatus().available.has(id)){notice('global-error',t('lockedError'));return;}
    remember();
    notice('global-error','');notice('level-error','');
    setLevel(id);
    reference=options.reference||null;
    if(!options.pop&&!reference)view().chat=false;
    const url=location.pathname+'?level='+encodeURIComponent(id)+(reference?'&ref='+encodeURIComponent(reference):'');
    if(options.replace)history.replaceState(null,'',url);
    else if(!options.pop&&location.pathname+location.search!==url){
      history.pushState(reference?{readerReference:true}:null,'',url);
    }
    const opened=!dialog.open;
    if(opened)dialog.showModal();
    render();
    if(opened)$('level-title').focus({preventScroll:true});
    if(reference)requestAnimationFrame(()=>{if(level()===id&&reference===options.reference)focusReference(reference);});
    else restoreScroll();
  }
  function close(options={}){
    remember();
    if(dialog.open)dialog.close();
    reference=null;
    setLevel(null);
    if(options.historyMode!=='none'&&location.search)history.pushState(null,'',location.pathname);
  }
  function navigate(){
    const query=new URLSearchParams(location.search), id=query.get('level');
    if(!id){close({historyMode:'none'});return;}
    if(!levelStatus().available.has(id)){close({historyMode:'none'});notice('global-error',t('lockedError'));return;}
    open(id,{reference:query.get('ref'),pop:true});
  }
  function back(){
    if(reference){
      if(history.state?.readerReference)history.back();
      else open(level(),{replace:true});
    }else if(view().chat&&window.innerWidth<=760)returnToSentence();
    else close();
  }
  function reset(){
    views.clear();
    rowKey=messageKey=messageLevel=quoteKey=headingKey=sourceKey=undefined;
  }
  function adjustViewport(){
    const viewport=window.visualViewport;
    if(!viewport||Math.abs(viewport.scale-1)>.01)return;
    dialog.style.setProperty('--reader-height',viewport.height+'px');
    dialog.style.setProperty('--reader-top',Math.max(0,viewport.offsetTop)+'px');
  }
  function initialize(){
    $('reader-back').addEventListener('click',back);
    $('reader-hide-chat').addEventListener('click',()=>returnToSentence());
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!composing)back();});
    window.addEventListener('popstate',navigate);
    window.visualViewport?.addEventListener('resize',adjustViewport);
    window.visualViewport?.addEventListener('scroll',adjustViewport);
    adjustViewport();
    document.addEventListener('click',event=>{
      const link=event.target.closest?.('a.internal-reference');
      if(!link||!dialog.open||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      const target=new URL(link.href,location.href).searchParams;
      if(!levelStatus().available.has(target.get('level'))){notice('level-error',t('lockedError'));return;}
      open(target.get('level'),{reference:target.get('ref')});
    });
    list.addEventListener('click',event=>{
      const item=event.target.closest('li[data-sentence]');
      if(!item)return;
      const index=Number(item.dataset.sentence);
      if(event.target.closest('.reader-question'))showConversation(index);
      if(event.target.closest('.reader-understand'))void advance(index);
    });
    quoteToggle.addEventListener('click',()=>{
      quoteToggle.setAttribute('aria-expanded',String(quoteToggle.getAttribute('aria-expanded')!=='true'));
      scheduleEquationCheck();
    });
    input.addEventListener('compositionstart',()=>{composing=true;$('reader-send').disabled=true;});
    input.addEventListener('compositionend',()=>{composing=false;view().draft=input.value;render();});
    input.addEventListener('input',()=>{
      view().draft=input.value;
      $('reader-send').disabled=composing||sending.has(level())||!input.value.trim();
    });
    form.addEventListener('submit',event=>{
      event.preventDefault();
      if(!composing&&input.value.trim())void send(level(),{sentence:view().quote,question:input.value});
    });
    input.addEventListener('keydown',event=>{
      if((event.metaKey||event.ctrlKey)&&event.key==='Enter'&&!event.isComposing&&!composing){
        event.preventDefault();
        form.requestSubmit();
      }
    });
  }
  return {open,close,render,reset,initialize,navigate};
}
