import {MAIN, newLesson, closed, tail, directBranches, planarColumns} from './card-tree.mjs';

export function createCardView({$, engine, state, level, setLevel, accept, t, words, element, levelStatus, language, needsBrowserKey,
  notice, renderRich, renderOriginal, renderLevelHeading, focusReference, scheduleEquationCheck, flyToUnlockedHouse, discardReferenceForward}) {
  const dialog = $('level-dialog'), viewport = $('card-viewport'), list = $('card-list'), editor = $('card-input');
  const preview = $('column-preview');
  const original = document.querySelector('.component-scroll'), menu = $('branch-menu');
  const views = new Map(), referenceViews = new Map();
  let referenceKey;
  let armed, paintKey, originalKey, move = 0, preparing, prepKey, composed = false, selection = false, guard = 0, imeEscape = 0;
  const record = id => state()?.progress.levels[id] || newLesson();
  function view() {
    const id = level();
    if (!views.has(id)) views.set(id,{column:record(id).active_column, panel:'canvas', anchor:null, reading:0, offsets:{}, draft:null});
    return views.get(id);
  }
  function remember() {
    if (!dialog.open || !level()) return;
    const v = view();
    if (v.panel === 'content') v.reading = original.scrollTop;
    else v.offsets[v.column] = viewport.scrollTop;
  }
  function snapshot() {
    remember();
    const v = view();
    return {panel:v.panel, column:v.column, anchor:v.anchor, reading:v.reading, offset:v.offsets[v.column]};
  }
  function align(id, fromBottom = false, pane = viewport, contents = list) {
    const body = [...contents.children].find(node => node.dataset.card === id);
    if (!body) return;
    const top = body.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop;
    pane.scrollTop = fromBottom ? Math.max(0, top + body.offsetHeight - pane.clientHeight + 12) : Math.max(0, top - 8);
  }
  async function action(name, extras, id = level()) {
    const body = {action:name,level_id:id,...extras,request_id:crypto.randomUUID()};
    for (let attempt=0; attempt<2; attempt++) {
      try {
        const result = await engine.request('/api/action',{...body,expected_revision:state().progress.revision});
        accept(result); return result;
      } catch (error) {
        if (attempt || error.publicCode !== 'progressChanged') throw error;
        accept(await engine.request('/api/game'));
      }
    }
  }
  function report(error) {
    const code = error.publicCode;
    notice(dialog.open ? 'level-error' : 'global-error',code && words()[code] ? t(code) : error.message);
  }
  function schedulePreparation() {
    if (!state() || needsBrowserKey() || document.hidden) return;
    const id = dialog.open ? level() : levelStatus().next?.id;
    const column = dialog.open ? view().column : MAIN;
    if (!id) return;
    const key = [id,column,state().progress.revision,language()].join('/');
    if (prepKey === key) return;
    prepKey = key; clearTimeout(preparing);
    preparing = setTimeout(() => {if (!document.hidden) engine.prepare(id,column);},650);
  }
  function cardButton(name, label, glyph) {
    const button = element('button','card-action '+name,glyph);
    button.type = 'button'; button.dataset.action = name; button.title = button.ariaLabel = label;
    return button;
  }
  function setArmed(cardId) {
    armed = cardId;
    for (const node of list.children) {
      const button = node.querySelector('[data-action="delete"]'), active = armed === node.dataset.card;
      button.dataset.confirm = String(active);
      button.textContent = active ? t('confirmDelete') : '×';
      button.setAttribute('aria-label',active ? t('confirmDelete') : t('deleteCard'));
    }
  }
  function renderTasks(jobs) {
    const box = $('card-tasks'); box.replaceChildren();
    for (const job of jobs) {
      const row = element('div','card-task');
      row.append(element('span','',job.error ? t(job.error) : t('preparing')[job.action]));
      if (job.error) {
        const retry = element('button','plain-button',t('retry'));
        retry.type='button'; retry.addEventListener('click',()=>perform('retry',job.card,{job:job.id},job.action)); row.append(retry);
        if (job.message) {
          const edit = element('button','plain-button',t('restoreInput'));
          edit.type='button'; edit.addEventListener('click',()=>openInput(job.action,job.card,job.message,job.id)); row.append(edit);
        }
      }
      box.append(row);
    }
    box.hidden = !jobs.length;
  }
  function renderCards(contents,lesson,column,jobs,cards=column.cards) {
    const last = tail(column), complete = closed(lesson,column);
    for (const card of cards) {
      const slot = element('li','card-slot'), article = element('article','learning-card');
      const leaf = card === last && !complete;
      slot.dataset.card = card.id; article.dataset.leaf = String(leaf); article.dataset.kind = card.kind;
      const text = element('div','card-text math-content');
      text.lang = card.language === '中文' ? 'zh-CN' : 'en';
      renderRich(text,card.text,{macroLevelId:level(),board:true});
      const actions = element('div','card-actions'), top = element('div','card-actions-stack');
      top.append(cardButton('delete',t('deleteCard'),'×'),cardButton('branch',t('branch'),'→'));
      actions.append(top);
      if (leaf) {
        const bottom = element('div','card-actions-row');
        const advance = cardButton('advance',t(card.kind === 'finish' ? 'finish' : 'advance'),'✓');
        advance.disabled = jobs.some(job => ['advance','rewrite'].includes(job.action) && job.card === card.id && !job.error);
        bottom.append(cardButton('rewrite',t('rewrite'),'↻'),advance);
        actions.append(bottom);
      }
      article.append(text,actions);slot.append(article);contents.append(slot);
    }
  }
  function render() {
    if (!dialog.open || !level() || !state()) return;
    const id = level(), info = state().game.levels.find(item => item.id === id);
    if (!info || !levelStatus().available.has(id)) {close();return;}
    const lesson = record(id), v = view();
    if (!lesson.columns[v.column]) {v.column = lesson.active_column; v.anchor = null; v.draft = null;}
    const column = lesson.columns[v.column], last = tail(column), complete = closed(lesson,column);
    const canvas = v.panel === 'canvas';
    dialog.dataset.panel = v.panel;
    $('card-canvas').hidden = !canvas; $('component-panel').hidden = canvas;
    $('mobile-content').setAttribute('aria-pressed',String(!canvas)); $('mobile-canvas').setAttribute('aria-pressed',String(canvas));
    const h = window.history.state?.referenceNav;
    $('mobile-back').disabled = !h?.depth; $('mobile-forward').disabled = !h?.forward;
    $('mobile-back').parentElement.hidden = !h?.depth && !h?.forward;
    const key = JSON.stringify([id,language(),state().progress.completed]);
    if (originalKey !== key) {
      renderLevelHeading(info); renderOriginal(info); originalKey = key;
      $('understand-all').textContent = lesson.completion ? t('understood') : words().understandComponent[info.type];
      $('understand-all').disabled = Boolean(lesson.completion);
    }
    $('column-name').textContent = column.id === MAIN ? t('mainLine') : t('branchLine');
    $('column-progress').textContent = t('cardCount')(column.cards.length);
    $('parent-column').hidden = !column.origin;
    viewport.dataset.column = column.id;
    const end = last?.id;
    if (!column.cards.some(c => c.id === v.anchor)) v.anchor = end || '';
    viewport.dataset.anchor = v.anchor || '';
    const jobs = Object.values(lesson.pending).filter(job => job.column === column.id);
    const signature = JSON.stringify([key,column.id,column.cards,complete,jobs.map(job=>[job.id,job.action,job.card,job.error]),Object.keys(lesson.columns).length]);
    if (signature !== paintKey) {
      const oldScroll = viewport.scrollTop;
      list.replaceChildren();
      viewport.dataset.planarIndex = String(planarColumns(lesson).indexOf(column.id));
      renderCards(list,lesson,column,jobs);
      setArmed(armed); viewport.scrollTop = oldScroll; paintKey = signature;
      renderTasks(jobs);
    }
    const draft = v.draft;
    $('card-editor').hidden = !(canvas && draft && draft.column === column.id);
    if (!$('card-editor').hidden) {
      $('card-question').textContent = t(draft.action === 'branch' ? 'branchQuestion' : 'rewriteQuestion');
      if (editor.value !== draft.text) editor.value = draft.text;
      $('submit-card').disabled = composed || !editor.value.trim();
    }
    scheduleEquationCheck(); schedulePreparation();
  }
  function showColumn(columnId, cardId, bottom = false) {
    const lesson = record(level()), column = lesson.columns[columnId];
    if (!column) return;
    remember(); move++; setArmed(null);
    const v = view();
    v.column = columnId; v.anchor = cardId || tail(column)?.id; v.panel = 'canvas'; paintKey = null;
    render(); align(v.anchor,bottom);
    if (lesson.active_column !== columnId) action('visit',{column:columnId}).catch(report);
  }
  function parentColumn() {
    const origin = record(level()).columns[view().column]?.origin;
    if (origin) showColumn(origin.column,origin.card);
  }
  function renderBranchChoices(box,lesson,column,onSelect) {
    for (const child of directBranches(lesson,column)) {
      const button = element(onSelect?'button':'div','branch-target'), content = element('span','math-content');
      renderRich(content,child.cards[0].text,{macroLevelId:level(),board:true});
      // The whole goal is the menu selection. Its citations remain active on the actual goal card.
      for (const link of content.querySelectorAll('a')) link.replaceWith(document.createTextNode(link.textContent));
      if(onSelect){
        button.type='button';button.dataset.column=child.id;
        button.addEventListener('click',()=>onSelect(child));
      }
      button.append(content);
      box.append(button);
    }
    if (!box.children.length) box.append(element('p','',t('noBranches')));
  }
  function openBranches() {
    move++; setArmed(null);
    const lesson = record(level()), column = lesson.columns[view().column], box = $('branch-targets');
    box.replaceChildren();
    renderBranchChoices(box,lesson,column,child=>{menu.close();showColumn(child.id,tail(child)?.id,true);});
    if(!menu.open) menu.showModal(); scheduleEquationCheck();
  }
  function prepareColumnPreview(direction) {
    const id = level(), position = move, lesson = record(id), column = lesson.columns[view().column];
    const origin = column.origin;
    if (direction > 0 && !origin) return null;
    preview.hidden=false;
    preview.replaceChildren();
    if(direction > 0){
      const cards = element('ol','card-list');
      const parent = lesson.columns[origin.column];
      const anchor = parent.cards.findIndex(card=>card.id===origin.card);
      const radius = Math.ceil(preview.clientHeight/46)+1;
      preview.append(cards);
      renderCards(cards,lesson,parent,[],parent.cards.slice(Math.max(0,anchor-radius),anchor+radius));
      align(origin.card,false,preview,cards);
    }else{
      const choices = element('div','branch-preview');
      renderBranchChoices(choices,lesson,column);
      preview.append(element('h3','',t('branches')),choices);
      preview.scrollTop=0;
    }
    for(const node of preview.querySelectorAll('[id]'))node.removeAttribute('id');
    scheduleEquationCheck();
    return () => {
      if(!dialog.open || level()!==id || move!==position || view().panel!=='canvas')return;
      if(direction>0)parentColumn();else openBranches();
    };
  }
  function switchPanel(panel) {
    if (view().panel === panel) return;
    remember(); move++; setArmed(null);
    const v = view(); v.panel = panel; render();
    if (panel === 'content') original.scrollTop = v.reading;
    else viewport.scrollTop = v.offsets[v.column] || 0;
  }
  function openInput(name,card,text,job) {
    move++; setArmed(null);
    const v = view(), old = v.draft;
    v.draft = {action:name,column:v.column,card,job,text:text ?? (old?.action === name && old.card === card ? old.text : '')};
    composed=false; guard=0; render(); editor.focus({preventScroll:true});
  }
  async function perform(name,card,extras = {}, effective = name) {
    const id = level(), v = view(), column = v.column, position = move;
    try {
      notice('level-error','');
      const result = await action(name,{column,card,...extras},id);
      if (!dialog.open || level() !== id) return;
      const deleteReturn = name === 'delete' && result.destination?.column === view().column && !record(id).columns[column];
      if (!dialog.open || level() !== id || move !== position || view().panel !== 'canvas' || view().column !== column && !deleteReturn) return;
      if (result.finished === 'level') {close();flyToUnlockedHouse(id);}
      else if (result.destination) showColumn(result.destination.column,result.destination.card,
        !['delete','rewrite'].includes(effective) && result.finished !== 'branch');
    } catch (error) {
      if (dialog.open && id === level() && !Object.values(record(id).pending).some(job => job.error && job.column === column)) report(error);
    }
  }
  async function open(id,options={}) {
    if (!levelStatus().available.has(id)) {notice('global-error',t('lockedError'));return;}
    notice('global-error','');
    if (needsBrowserKey()) {window.openProof2GameConnection({whenReady:()=>open(id,options)});return;}
    remember(); move++; setArmed(null); setLevel(id);
    const url = location.pathname+'?level='+encodeURIComponent(id)+(options.reference ? '&ref='+encodeURIComponent(options.reference) : '');
    if (options.historyMode !== 'none' && (options.reference || location.pathname+location.search !== url)) {
      const depth = (history.state?.referenceNav?.depth || 0)+1;
      if (!options.reference) discardReferenceForward();
      history.pushState(options.reference ? {referenceNav:{depth,key:crypto.randomUUID()}} : null,'',url);
    }
    referenceKey=history.state?.referenceNav?.key;
    const v = view(), source = options.source;
    if (source) {
      v.panel=source.panel; v.column=source.column; v.anchor=source.anchor; v.reading=source.reading; v.offsets[v.column]=source.offset;
    } else if (options.reference) v.panel='content';
    if (!dialog.open) dialog.showModal();
    originalKey=null; paintKey=null; render();
    if (v.panel === 'content') {
      original.scrollTop=v.reading;
      if (options.reference && !source) focusReference(options.reference);
    } else if (Object.hasOwn(v.offsets,v.column)) viewport.scrollTop=v.offsets[v.column];
    else align(tail(record(id).columns[v.column])?.id,true);
    const lesson=record(id);
    if (!lesson.columns[MAIN].cards.length && !Object.values(lesson.pending).some(job=>job.action==='start')) {
      perform('start',null,{column:MAIN});
    } else engine.resume();
  }
  function close(options={}) {
    remember(); move++; armed=null;referenceKey=null;
    if (menu.open) menu.close();
    if (dialog.open) dialog.close();
    setLevel(null);
    if (options.historyMode !== 'none' && location.search) {
      discardReferenceForward(); history.pushState(null,'',location.pathname);
    }
    schedulePreparation();
  }
  function navigate(fromHistory) {
    if (!state()) return;
    if (fromHistory && referenceKey && dialog.open) referenceViews.set(referenceKey,snapshot());
    const query=new URLSearchParams(location.search), id=query.get('level');
    if (!id) {close({historyMode:'none'});return;}
    if (!levelStatus().available.has(id)) {close({historyMode:'none'});notice('global-error',t('lockedError'));return;}
    open(id,{historyMode:'none',reference:query.get('ref'),source:fromHistory ? referenceViews.get(history.state?.referenceNav?.key) || history.state?.referenceNav?.source : null});
  }
  function reset() {views.clear();referenceViews.clear();referenceKey=null; move++; paintKey=originalKey=prepKey=null; armed=null;}
  function initialize() {
    $('mobile-canvas').addEventListener('click',()=>switchPanel('canvas'));
    $('mobile-content').addEventListener('click',()=>switchPanel('content'));
    $('close-level-small').addEventListener('click',()=>close());
    $('close-branches').addEventListener('click',()=>menu.close());
    $('parent-column').addEventListener('click',parentColumn);
    $('child-columns').addEventListener('click',openBranches);
    $('mobile-back').addEventListener('click',()=>history.back());
    $('mobile-forward').addEventListener('click',()=>history.forward());
    $('understand-all').addEventListener('click',async()=>{
      const id=level();
      try {await action('understand_all',{},id); if(level()===id){close();flyToUnlockedHouse(id);}} catch(error){report(error);}
    });
    list.addEventListener('click',event=>{
      const button=event.target.closest('button[data-action]'), card=button?.closest('[data-card]')?.dataset.card;
      if (!button || !card) return;
      const name=button.dataset.action;
      if (name==='delete' && armed!==card) {move++;setArmed(card);return;}
      setArmed(null);
      if (name==='branch' || name==='rewrite') openInput(name,card);
      else {move++;perform(name,card);}
    });
    $('cancel-input').addEventListener('click',()=>{view().draft=null; move++;composed=false;render();});
    editor.addEventListener('input',()=>{if(view().draft)view().draft.text=editor.value; $('submit-card').disabled=composed||!editor.value.trim();});
    editor.addEventListener('compositionstart',()=>{composed=true;selection=false;guard=0;$('submit-card').disabled=true;});
    editor.addEventListener('compositionend',()=>{composed=false;guard=selection?0:Date.now()+200;selection=false;
      if(view().draft)view().draft.text=editor.value; $('submit-card').disabled=!editor.value.trim();});
    editor.addEventListener('keydown',event=>{
      if (composed || event.isComposing || event.keyCode===229) {
        selection=event.key===' ' || /^\d$/.test(event.key) || /^(Space|Digit\d|Numpad\d)$/.test(event.code);
        if(event.key==='Escape')imeEscape=Date.now()+250;
        return;
      }
      if (event.key==='Enter' && !event.shiftKey) {
        event.preventDefault();
        if (!event.repeat && Date.now()>=guard) $('card-form').requestSubmit();
      }
    });
    editor.addEventListener('keyup',event=>{if(event.key==='Enter'||selection){guard=0;selection=false;}});
    $('card-form').addEventListener('submit',event=>{
      event.preventDefault();
      const v=view(), draft=v.draft, message=editor.value.trim();
      if (!draft || !message || composed || Date.now()<guard && event.submitter!==$('submit-card')) return;
      v.draft=null; move++;editor.blur();render();
      if(draft.job && record(level()).pending[draft.job]?.message===message) perform('retry',draft.card,{job:draft.job},draft.action);
      else perform(draft.action,draft.card,{message,...(draft.job ? {replace_job:draft.job} : {})});
    });
    dialog.addEventListener('cancel',event=>{
      event.preventDefault(); if(composed || Date.now()<imeEscape)return;
      if(view().draft && view().panel==='canvas'){view().draft=null;move++;render();}else close();
    });
    document.addEventListener('click',event=>{
      const link=event.target.closest?.('a.internal-reference');
      if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!dialog.open)return;
      event.preventDefault();
      const query=new URL(link.href,location.href).searchParams;
      if(!levelStatus().available.has(query.get('level')))return;
      referenceKey ||= crypto.randomUUID();
      const source = snapshot();
      referenceViews.set(referenceKey,source);
      history.replaceState({referenceNav:{...history.state?.referenceNav,depth:history.state?.referenceNav?.depth||0,
        key:referenceKey,forward:true,source}},'',location.href);
      open(query.get('level'),{reference:query.get('ref')});
    });
    window.addEventListener('popstate',()=>navigate(true));
    window.addEventListener('pagehide',()=>clearTimeout(preparing));
    document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(preparing);prepKey=null;}else schedulePreparation();});
    setupDrag(viewport,preview,()=>{move++;setArmed(null);},prepareColumnPreview);
    viewport.addEventListener('wheel',()=>{move++;},{passive:true});
    function size() {
      const vv=window.visualViewport;
      if (vv && Math.abs(vv.scale-1)>.01) return;
      const root=document.documentElement;
      root.style.setProperty('--game-height',(vv?.height||innerHeight)+'px');
      root.style.setProperty('--game-width',(vv?.width||innerWidth)+'px');
      root.style.setProperty('--game-top',(vv?.offsetTop||0)+'px');
      root.style.setProperty('--game-left',(vv?.offsetLeft||0)+'px');
      scheduleEquationCheck();
    }
    size();window.addEventListener('resize',size);
    window.visualViewport?.addEventListener('resize',size);
    window.visualViewport?.addEventListener('scroll',size);
  }
  return {open,close,render,reset,initialize,navigate,schedulePreparation};
}

function setupDrag(viewport, preview, moving, preparePreview) {
  let drag, settling=false, suppress=false;
  const translate = offset => 'translateX('+offset+'px)';
  function renderMotion(drag,offset) {
    drag.offset = offset;
    viewport.style.transform = translate(offset);
    if(drag.commit)preview.style.transform = translate(offset-drag.direction*drag.width);
  }
  function clearMotion() {
    viewport.style.transform='';
    preview.style.transform='';
    preview.hidden=true;
    preview.replaceChildren();
  }
  viewport.addEventListener('pointerdown',event=>{
    if(event.button!==0 || !event.isPrimary || settling)return;
    suppress=false;
    if(event.target.closest('button'))return;
    const formula=event.target.closest('.equation-frame')?.firstElementChild;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,top:viewport.scrollTop,formula:formula?.scrollWidth>formula?.clientWidth+1 ? formula : null,
      left:formula?.scrollLeft || 0,axis:null,start:event.timeStamp,width:viewport.clientWidth,offset:0};
  });
  viewport.addEventListener('pointermove',event=>{
    if (!drag || drag.id!==event.pointerId)return;
    const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
    if (!drag.axis) {
      if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
      drag.axis=Math.abs(dx)>Math.abs(dy) ? (drag.formula?'formula':'columns') : 'reading';
      viewport.setPointerCapture(event.pointerId); moving(); suppress=true;
    }
    event.preventDefault();
    if(drag.axis==='reading')viewport.scrollTop=drag.top-dy;
    if(drag.axis==='formula')drag.formula.scrollLeft=drag.left-dx;
    if(drag.axis==='columns'){
      const direction=Math.sign(dx) || drag.direction || 1;
      if(direction!==drag.direction){
        preview.hidden=true;
        drag.direction=direction;drag.commit=preparePreview(direction);
      }
      const distance=drag.commit ? Math.min(Math.abs(dx),drag.width) : Math.min(48,Math.abs(dx)/3);
      renderMotion(drag,direction*distance);
    }
  });
  function end(event,cancelled=false) {
    if(!drag || drag.id!==event.pointerId)return;
    const previous=drag; drag=null;
    if(viewport.hasPointerCapture(event.pointerId))viewport.releasePointerCapture(event.pointerId);
    if(previous.axis!=='columns')return;
    const distance=Math.abs(previous.offset), elapsed=Math.max(1,event.timeStamp-previous.start);
    const commit=!cancelled && previous.commit && (distance>=Math.max(44,previous.width*.18) ||
      (distance>=25 && distance/elapsed>.55));
    const destination=commit ? previous.direction*previous.width : 0;
    function finish(){
      settling=false;
      clearMotion();
      if(commit)previous.commit();
    }
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches || previous.offset===destination){finish();return;}
    settling=true;
    const options={duration:210,easing:'cubic-bezier(.2,.7,.3,1)'};
    const animate=(element,from,to)=>element.animate([{transform:translate(from)},{transform:translate(to)}],options);
    const animation=animate(viewport,previous.offset,destination);
    if(previous.commit){
      const previewOrigin=previous.direction*previous.width;
      animate(preview,previous.offset-previewOrigin,destination-previewOrigin);
    }
    animation.finished.then(finish,finish);
  }
  viewport.addEventListener('pointerup',event=>end(event));
  viewport.addEventListener('pointercancel',event=>end(event,true));
  viewport.addEventListener('lostpointercapture',event=>{if(event.target===viewport && !viewport.hasPointerCapture(event.pointerId))end(event,true);});
  viewport.addEventListener('click',event=>{if(suppress && event.detail){suppress=false;event.preventDefault();event.stopImmediatePropagation();}},true);
}
