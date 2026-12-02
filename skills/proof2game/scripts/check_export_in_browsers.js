// Run against an actual exported directory. The provider response is synthetic.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium,webkit,devices}=require('playwright');
const {expect}=require('playwright/test');
const site=path.resolve(process.argv[2]);
const base=new URL('https://example.test/games/synthetic/');
const mime={'.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.html':'text/html','.json':'application/json',
  '.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.webp':'image/webp'};
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST, OPTIONS'};

async function check(type,device) {
  const browser=await type.launch();
  let stage='map', page;
  try {
    const context=await browser.newContext({...device,locale:'en-US',reducedMotion:'reduce'});
    page=await context.newPage(); page.setDefaultTimeout(6500);
    const problems=[], requests=[], game=JSON.parse(await fs.readFile(path.join(site,'game.json'),'utf8'));
    const reference=Object.entries(game.internal_references||{}).find(([,ref])=>ref.level_id===game.levels[1]?.id)?.[0];
    const wide='\\('+Array.from({length:35},(_,i)=>'a_{'+i+'}').join('+')+'\\)';
    let failRewrite=false, rejectBranch=false;
    page.on('pageerror',error=>problems.push(error.message));
    await context.route('**/*',async route=>{
      const request=route.request(), url=new URL(request.url());
      if(url.origin===base.origin && url.pathname.startsWith(base.pathname)){
        assert(!request.headers().authorization);
        const file=path.resolve(site,decodeURIComponent(url.pathname.slice(base.pathname.length))||'index.html');
        assert(file.startsWith(site+path.sep));
        try{return await route.fulfill({body:await fs.readFile(file),contentType:mime[path.extname(file)]||'application/octet-stream'});}
        catch{return route.fulfill({status:404});}
      }
      assert.equal(url.href,'https://api.deepseek.com/chat/completions');
      if(request.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
      const body=request.postDataJSON();
      assert.equal(body.model,'deepseek-flash');
      assert(request.headers().authorization.startsWith('Bearer synthetic'));
      const prompt=body.messages[0].content;
      let answer='OK';
      if(prompt!=='Reply with OK.'){
        const c=JSON.parse(prompt.split('CONTEXT DATA:\n')[1]);requests.push(c.action);
        if(rejectBranch && c.action==='branch'){rejectBranch=false;return route.fulfill({status:401,headers:cors});}
        if(failRewrite && c.action==='rewrite')return route.fulfill({status:503,headers:cors});
        const zh=c.language==='中文', main=c.column==='main';
        let kind, text;
        if(c.action==='start'){kind='opening';text=zh?'先观察实数的平方。':'Consider the square of '+wide+(reference?' in \\ref{'+reference+'}':'')+'.';}
        else if(c.action==='branch'){kind='goal';text=(zh?'讨论':'Explore ')+c.player_input+(zh?'。':'.');}
        else if(c.action==='rewrite'){kind=c.target.kind;text=zh?'先看一个具体的实数。':'First consider one real number.';}
        else {
          const cards=c.learning[c.level.id].columns.find(l=>l.id===c.column).cards;
          kind=cards.length>=(main?5:2) ? 'finish' : 'step';
          text=kind==='finish' ? (main?'Do you understand this original level?':'Do you understand this branch goal?') :
            'At this step, substitute '+String.raw`\(x=2\)`+' into the expression.';
        }
        answer=JSON.stringify({kind,text});
      }
      return route.fulfill({status:200,headers:cors,json:{choices:[{finish_reason:'stop',message:{content:answer}}]}});
    });
    const $=sel=>page.locator(sel), cards=$('#card-list .card-slot'), corners=(name,index=-1)=>cards.nth(index).locator('[data-action="'+name+'"]');
    const api=()=>page.evaluate(()=>window.proof2gameBrowser.request('/api/save/export'));
    const level=game.levels[0].id, second=game.levels[1]?.id;
    async function openHouse(id) {
      const house=$('.level-node[data-level-id="'+id+'"]');
      if(await house.getAttribute('data-focused')!=='true') await house.click();
      await house.click();
    }
    async function typeInput(action,text,index=-1) {
      await corners(action,index).click();
      await $('#card-input').fill(text); await $('#submit-card').click();
    }
    const back=()=>$('#parent-column').click();
    async function menuPick(index){await $('#child-columns').click();await $('#branch-targets button').nth(index).click();}
    async function drag(dx,dy,target=page.locator('#card-viewport'),touch=false) {
      const box=await target.boundingBox();
      const x=box.x+box.width*.5,y=box.y+Math.min(box.height*.45,85);
      if(touch && type===chromium) {
        const protocol=await context.newCDPSession(page);
        const dispatch=(name,points)=>protocol.send('Input.dispatchTouchEvent',{type:name,touchPoints:points});
        await dispatch('touchStart',[{x,y}]);
        for(let i=1;i<=8;i++)await dispatch('touchMove',[{x:x+dx*i/8,y:y+dy*i/8}]);
        await dispatch('touchEnd',[]);await protocol.detach();
      } else {
        await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();
      }
    }
    await page.goto(base.href);
    await expect($('.level-node')).toHaveCount(1);
    assert.equal(await page.evaluate(()=>document.documentElement.lang),'en');
    const dimensions=await $('#map-scroll').boundingBox();
    assert(dimensions.height>dimensions.width && dimensions.height>page.viewportSize().height*.9);
    const [brand,settings,progress,next]=await Promise.all(
      ['.wordmark','#map-settings-toggle','.intro','#next-level'].map(selector=>$(selector).boundingBox())
    );
    const size=page.viewportSize();
    assert(brand.x<30 && settings.x+settings.width>size.width-30 && Math.abs(brand.y-settings.y)<2);
    assert(progress.x<30 && next.x+next.width>size.width-30);
    assert(Math.abs(progress.y+progress.height-next.y-next.height)<2 && next.y+next.height>size.height-30);
    stage='settings above the map';
    const settingsPanel=$('#map-settings'),settingsTrigger=$('#map-settings-toggle');
    await settingsTrigger.click();
    await expect(settingsPanel).toBeVisible();
    await expect(settingsTrigger).toHaveAttribute('aria-expanded','true');
    for (const selector of ['#language-map','#save-game','#open-saves','#connection-check']) {
      const control=$(selector);
      await expect(control).toBeVisible();
      assert(await control.evaluate(node=>{
        const {x,y,width,height}=node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(x+width/2,y+height/2));
      }),selector+' should receive input above the map');
    }
    const openingHouse=await $('.level-node').first().boundingBox();
    await page.touchscreen.tap(openingHouse.x+openingHouse.width/2,openingHouse.y+openingHouse.height/2);
    await expect(settingsPanel).not.toBeVisible();
    await expect($('#ai-dialog')).not.toBeVisible();
    await expect($('#level-dialog')).not.toBeVisible();
    await settingsTrigger.click();
    await page.keyboard.press('Escape');
    await expect(settingsPanel).not.toBeVisible();
    await expect(settingsTrigger).toBeFocused();
    await $('#next-level').click();await openHouse(level);
    await expect($('#ai-dialog')).toBeVisible();
    await expect($('#ai-providers a')).toHaveAttribute('target','_blank');
    await $('#deepseek-key').fill('synthetic-local-check');
    await $('#ai-providers button[type="submit"]').click();
    stage='opening card and formula scrolling';
    await expect(cards).toHaveCount(1); await expect(corners('advance')).toBeVisible();
    await expect($('.mobile-panels button')).toHaveCount(2);
    await expect($('#card-list .equation-frame[data-scroll-hint]')).toHaveCount(1);
    const formula=$('#card-list .equation-frame[data-scroll-hint] > :first-child');
    const distance=await formula.evaluate(scroller=>{
      const frame=scroller.parentElement, before=document.createElement('span');
      const line=document.createElement('span');
      line.style.whiteSpace='nowrap';
      before.className='equation-baseline';
      frame.style.maxWidth='50%';frame.before(line);line.append('M',before,frame,'M');
      const distance=Math.abs(scroller.querySelector('.equation-baseline').getBoundingClientRect().bottom-before.getBoundingClientRect().bottom);
      line.before(frame);line.remove();frame.style.removeProperty('max-width');return distance;
    });
    assert(distance<1.5,'scrollable inline math should share the adjacent text baseline; distance='+distance);
    await drag(-80,0,formula);
    assert(await formula.evaluate(el=>el.scrollLeft>0));
    await expect($('#branch-menu')).not.toBeVisible();
    const firstId=await cards.first().getAttribute('data-card');
    if(reference) await expect(cards.first().locator('.reference-locked')).toContainText('Locked');
    const [remove,branch,rewrite,advance]=await Promise.all(
      ['delete','branch','rewrite','advance'].map(name=>corners(name).boundingBox())
    );
    assert(remove.x===branch.x && remove.y+remove.height<=branch.y,'delete sits directly above branch');
    assert(rewrite.x+rewrite.width<=advance.x && rewrite.y===advance.y);
    assert(branch.x===advance.x && branch.y+branch.height<=advance.y);
    const textRect=await cards.first().locator('.card-text').boundingBox();
    assert(textRect.x+textRect.width<rewrite.x);
    assert.equal(await cards.first().locator('.card-text').evaluate(node=>getComputedStyle(node).fontSize),'15px');
    stage='branch retry on replaced credential';
    rejectBranch=true;
    await typeInput('branch','the first example');
    await expect($('#ai-dialog')).toBeVisible();
    await $('#deepseek-key').fill('synthetic-replacement');
    await $('#ai-providers button[type="submit"]').click();
    await expect(cards.last().locator('article')).toHaveAttribute('data-kind','goal');
    await corners('advance').click();await expect(cards).toHaveCount(2);
    await expect(cards.first().locator('button')).toHaveCount(2);
    await typeInput('branch','a nested example',0);
    await expect(cards.last().locator('.card-text')).toContainText('nested');
    const nestedLesson=(await api()).progress.levels[level];
    const nestedColumn=Object.values(nestedLesson.columns).find(col=>col.topic==='a nested example');
    stage='interactive column movement and snap-back';
    await page.emulateMedia({reducedMotion:'no-preference'});
    const panel=await $('#card-viewport').boundingBox();
    const pointer={x:panel.x+panel.width/2,y:panel.y+panel.height-28};
    await page.mouse.move(pointer.x,pointer.y);await page.mouse.down();
    await page.mouse.move(pointer.x+18,pointer.y,{steps:4});
    assert.equal(await $('#card-viewport').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41),18);
    await expect($('#column-preview article').first()).toContainText('the first example');
    await expect($('#card-viewport')).toHaveAttribute('data-column',nestedColumn.id);
    await page.mouse.up();await expect($('#column-preview')).not.toBeVisible();
    await expect($('#card-viewport')).toHaveAttribute('data-column',nestedColumn.id);
    await drag(75,0,cards.last().locator('.card-text'),true);
    await expect($('#card-viewport')).toHaveAttribute('data-column',nestedColumn.origin.column);
    await expect($('#card-viewport')).toHaveAttribute('data-anchor',nestedColumn.origin.card);
    await page.emulateMedia({reducedMotion:'reduce'});
    await corners('advance').click();await expect(cards.last().locator('article')).toHaveAttribute('data-kind','finish');
    await corners('advance').click();await expect($('#card-viewport')).toHaveAttribute('data-anchor',firstId);
    await expect(corners('rewrite')).toBeVisible();
    stage='same origin, ordered direct menu and rewrite';
    await typeInput('branch','the second example');await expect(cards.last().locator('.card-text')).toContainText('second');await back();
    await corners('advance').click();await expect(cards).toHaveCount(2);
    await typeInput('branch','from below');await expect(cards.last().locator('.card-text')).toContainText('below');await back();
    await page.emulateMedia({reducedMotion:'no-preference'});
    const leftPane=await $('#card-viewport').boundingBox(), centerX=leftPane.x+leftPane.width/2, bottomY=leftPane.y+leftPane.height-28;
    await page.mouse.move(centerX,bottomY);await page.mouse.down();
    await page.mouse.move(centerX-22,bottomY,{steps:4});
    assert.equal(await $('#card-viewport').evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m41),-22);
    await expect($('#column-preview .branch-target')).toHaveCount(3);
    await expect($('#branch-menu')).not.toBeVisible();
    await page.mouse.up();await expect($('#column-preview')).not.toBeVisible();
    await expect($('#branch-menu')).not.toBeVisible();
    await drag(-85,0,cards.last().locator('.card-text'));
    await expect($('#branch-targets button')).toHaveCount(3);
    await page.emulateMedia({reducedMotion:'reduce'});
    const goals=await $('#branch-targets button').allTextContents();
    assert(goals[0].includes('first')&&goals[1].includes('second')&&goals[2].includes('below'));
    await $('#branch-targets button').first().click();
    await expect(cards.last().locator('article')).toHaveAttribute('data-kind','finish');
    await expect(cards.last().locator('button')).toHaveCount(2);await back();
    const secondCard=await cards.last().getAttribute('data-card');
    failRewrite=true;await typeInput('rewrite','explain differently');
    await expect($('#card-tasks')).toContainText('retry',{ignoreCase:true});
    await expect(cards.last()).toHaveAttribute('data-card',secondCard);
    failRewrite=false;await $('#card-tasks').getByRole('button',{name:'Retry',exact:true}).click();
    await expect(cards.last().locator('.card-text')).toContainText('one real number');
    await menuPick(2);await expect(cards.last().locator('.card-text')).toContainText('below');await back();
    stage='draft, original confirmation, save and rewind';
    await corners('rewrite').click();await $('#card-input').fill('temporary draft');
    await $('#mobile-content').click();await $('#mobile-canvas').click();await expect($('#card-input')).toHaveValue('temporary draft');
    await $('#cancel-input').click();
    await $('#mobile-content').click();await $('#understand-all').click();
    await expect($('#level-dialog')).not.toBeVisible();
    await $('#map-settings-toggle').click();await $('#save-game').click();
    await expect($('#save-toast')).toContainText('saved',{ignoreCase:true});
    if(second) {
      await openHouse(second);await expect(cards).toHaveCount(1);await $('#close-level-small').click();
    }
    await openHouse(level);await $('#mobile-canvas').click();
    if(reference && second){
      stage='card citation, highlight and two-way reference history';
      await cards.first().locator('.internal-reference').click();
      await expect($('#component-panel')).toBeVisible();await expect($('#component-panel .reference-target,#level-title.reference-target')).toBeVisible();
      if(game.internal_references[reference].kind==='statement' && game.levels[1].result_sections)
        await expect($('#component-panel .formal-statement.reference-target')).toBeVisible();
      await $('#mobile-back').click();await expect($('#card-canvas')).toBeVisible();await expect($('#card-viewport')).toHaveAttribute('data-column','main');
      await $('#mobile-forward').click();await expect($('#component-panel')).toBeVisible();await $('#mobile-back').click();
      await expect($('#card-canvas')).toBeVisible();
    }
    await corners('delete').click();await expect(corners('delete')).toHaveText('Confirm');await expect(cards).toHaveCount(2);
    await corners('delete').click();await expect(cards).toHaveCount(1);await expect(corners('advance')).toBeVisible();
    const locked=await api();assert.deepEqual(locked.progress.completed,[]);
    if(reference) await expect(cards.first().locator('.reference-locked')).toContainText('Locked');
    if(second) assert(locked.progress.levels[second].columns.main.cards.length);
    await $('#close-level-small').click();await expect($('.level-node')).toHaveCount(1);
    await $('#map-settings-toggle').click();await $('#open-saves').click();
    await $('#save-list button').first().click();await expect($('#save-toast')).toContainText('Loaded');
    await expect($('.level-node')).toHaveCount(2);
    await $('#map-settings-toggle').click();await $('#language-map').selectOption('中文');await openHouse(level);
    await expect($('#mobile-canvas')).toHaveText('卡片画布');await expect(corners('advance')).toBeVisible();
    stage='delete entire main tree and regenerate in Chinese';
    await corners('delete',0).click();await expect(corners('delete',0)).toHaveText('确认');await corners('delete',0).click();
    await expect(cards).toHaveCount(1);await expect(cards.first().locator('.card-text')).toContainText('实数');
    await page.reload();await expect(cards.first().locator('.card-text')).toContainText('实数');
    stage='Chinese input composition, typed submission and vertical reading';
    for(const name of ['branch','rewrite']){
      await corners(name).click();
      await $('#card-input').dispatchEvent('compositionstart');
      await $('#card-input').fill('shili');
      await $('#card-input').dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});
      await $('#card-form').evaluate(form=>form.requestSubmit());
      await expect($('#card-editor')).toBeVisible();await expect($('#submit-card')).toBeDisabled();
      await $('#card-input').fill('实例');
      await $('#card-input').dispatchEvent('compositionend',{data:'实例'});
      await $('#card-input').dispatchEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true});
      await expect($('#card-editor')).toBeVisible();
      await $('#card-input').dispatchEvent('keyup',{key:'Enter',code:'Enter'});
      await $('#card-input').press('Shift+Enter');await expect($('#card-input')).toHaveValue(/\n/);
      await $('#card-input').press('Enter');await expect($('#card-editor')).not.toBeVisible();
      if(name==='branch'){await expect(cards.first().locator('article')).toHaveAttribute('data-kind','goal');await back();}
      else await expect(cards.last().locator('.card-text')).toContainText('先看');
    }
    for(let i=0;i<4;i++){
      await corners('advance').click();await expect(cards).toHaveCount(i+2);
    }
    await page.setViewportSize({width:393,height:470});
    await page.waitForFunction(()=>{const el=document.getElementById('card-viewport');return el.scrollHeight>el.clientHeight;});
    await $('#card-viewport').evaluate(el=>{el.scrollTop=0;});
    await drag(5,-75,$('#card-viewport'),true);
    assert(await $('#card-viewport').evaluate(el=>el.scrollTop)>0);
    await expect($('#card-viewport')).toHaveAttribute('data-column','main');
    assert.deepEqual(problems,[]);assert(!JSON.stringify(await api()).includes('synthetic-replacement'));
    stage='compact viewport and standalone safe areas';
    await $('#close-level-small').click();
    for (const [height,top,bottom] of [[696,0,0],[852,59,34]]) {
      await page.setViewportSize({width:393,height});
      await page.waitForFunction(h=>Math.abs(document.getElementById('map-scroll').clientHeight-h)<2,height);
      await $('.game-shell').evaluate((shell,insets)=>{
        shell.style.setProperty('--safe-top',insets[0]+'px');
        shell.style.setProperty('--safe-bottom',insets[1]+'px');
      },[top,bottom]);
      const toolbar=await $('#map-settings-toggle').boundingBox(), counter=await $('.intro').boundingBox();
      assert(toolbar.y>=top+12 && toolbar.y<top+29);
      const gap=height-counter.y-counter.height;
      assert(gap>=bottom+12 && gap<bottom+29,'incorrect progress safe area, bottom gap '+gap);
    }
    console.log(JSON.stringify({browser:type.name(),viewport:page.viewportSize(),checks:'portrait, map, formulas, branches, rewrite, pruning, retry, saves and language',requests:requests.length}));
  } catch(error) {
    const details=await page?.evaluate(()=>({level:location.search,column:document.querySelector('#card-viewport')?.dataset.column,
      anchor:document.querySelector('#card-viewport')?.dataset.anchor, tasks:document.querySelector('#card-tasks')?.textContent,
      error:document.querySelector('#level-error')?.textContent, menu:document.querySelector('#branch-menu')?.open,
      cards:[...document.querySelectorAll('.learning-card')].map(card=>card.dataset.kind)})).catch(()=>null);
    console.error(JSON.stringify(details));
    throw new Error(type.name()+' '+stage+': '+error.message,{cause:error});
  } finally {await browser.close();}
}
(async()=>{
  await check(chromium,devices['Pixel 7']);
  await check(webkit,devices['iPhone 15']);
})().catch(error=>{console.error(error.message);process.exitCode=1;});
