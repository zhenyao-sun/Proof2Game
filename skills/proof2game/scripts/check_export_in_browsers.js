// Run from the hosted-export fixture. Only its files and the DeepSeek text API are served.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium, webkit, devices } = require('playwright');
const { expect } = require('playwright/test');

const site = path.resolve(process.argv[2]);
const base = new URL('https://example.test/games/synthetic/');
const contentTypes = {'.mjs':'text/javascript', '.js':'text/javascript', '.css':'text/css', '.html':'text/html',
  '.json':'application/json', '.woff2':'font/woff2', '.woff':'font/woff', '.webp':'image/webp'};
const cors = {'access-control-allow-origin':'*', 'access-control-allow-headers':'authorization,content-type',
  'access-control-allow-methods':'POST, OPTIONS'};
const noUnderstanding = {kind:'none', scope:'partial', description:'', quote:'', level_id:null};

async function check(browserType, device) {
  const browser = await browserType.launch();
  let page, stage = 'Create browser context';
  const pageErrors = [], unexpected = [], failedRequests = [];
  const requests = {verification:0, guide:0, chat:0, preflight:0};
  let rejectPrediction=false, holdChat=null;
  const reuseQuestion='Using the entries already visible on the blackboard, explain in one sentence why a later statement can impose x ≥ 0 without changing the general convention. Please leave the blackboard unchanged for this turn.';
  let reuseRepairs=0;
  const terms=Array.from({length:5},(_,i)=>String.raw`\underbrace{(a_{`+i+'}+b_{'+i+'}+c_{'+i+'}+d_{'+i+'})^2}_{T_{'+i+'}}');
  const wideFormula=[String.raw`\[`,String.raw`\begin{aligned}`,'S &= '+terms.join('\n+\n'),String.raw`\ge0`,String.raw`\end{aligned}`,String.raw`\]`].join('\n');

  try {
    const context = await browser.newContext({...device, locale:'en-US', reducedMotion:'reduce', serviceWorkers:'block'});
    page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(String(error)));
    page.on('requestfailed', request => {
      const url = new URL(request.url());
      failedRequests.push([request.method(), url.origin+url.pathname, request.failure()?.errorText]);
    });
    // Keep only control names and event order from the credential form.
    await page.addInitScript(() => {
      window.verificationEvents = [];
      for (const type of ['touchend','pointerup','change','focusout','click','submit']) {
        document.addEventListener(type, event => {
          const form = event.target.closest?.('.provider-connection');
          if (!form) return;
          const control = event.target.closest('button,input') || form;
          window.verificationEvents.push([form.querySelector('input').id, type, control.id || control.type || control.tagName]);
          if (window.verificationEvents.length > 32) window.verificationEvents.shift();
        }, {capture:true, passive:true});
      }
    });
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === base.origin && url.pathname.startsWith(base.pathname)) {
        const relative = decodeURIComponent(url.pathname.slice(base.pathname.length)) || 'index.html';
        const filename = path.resolve(site, relative);
        assert(filename.startsWith(site + path.sep));
        try {
          return await route.fulfill({body:await fs.readFile(filename), contentType:contentTypes[path.extname(filename)] || 'application/octet-stream'});
        } catch {
          return route.fulfill({status:404, body:'Missing test fixture asset'});
        }
      }
      if (url.href === 'https://api.deepseek.com/chat/completions' && request.method() === 'OPTIONS') {
        requests.preflight++;
        return route.fulfill({status:204, headers:cors});
      }
      if (url.href === 'https://api.deepseek.com/chat/completions') {
        const body = request.postDataJSON();
        const prompt = body.messages[0].content;
        let content;
        if (prompt === 'Reply with OK.') { requests.verification++; content = 'OK'; }
        else {
          const instructions = typeof prompt === 'string' ? prompt : prompt[0].text;
          assert(!(body.tools || []).some(tool => /draw|illustrat|image/i.test(tool.function.name)));
          const chat = instructions.startsWith('Respond to');
          const context=JSON.parse(instructions.split('CONTEXT DATA:\n')[1].split('\nReturn ONLY')[0]);
          if(rejectPrediction && context.action==='predict')return route.fulfill({status:503,headers:cors});
          if(chat&&holdChat)await holdChat.promise;
          const reply = {message:chat ? 'A synthetic chat answer.' : 'A synthetic guided explanation.', understanding:noUnderstanding};
          if (chat) requests.chat++;
          else {
            requests.guide++;
            const detail=/^Explain term (\d)/.exec(context.player_message||'');
            const addition=/^Consider another real input, (\d+)/.exec(context.player_message||'');
            const reuse=detail || ['Please explain this convention.',reuseQuestion,'Use just the formula on the board.'].includes(context.player_message);
            const closing=context.action==='predict'||context.player_message==='Use just the formula on the board.';
            const math=(context.action==='start'?wideFormula:String.raw`\[(x-`+requests.guide+String.raw`)^2\ge0\]`)+(context.level.id==='main'?' '+String.raw`\ref{ms:main}`:'');
            Object.assign(reply,{phase:closing?'goal_confirmation':'step',
              board:reuse?[]:[{kind:addition&&[2,4].includes(Number(addition[1]))?'side':'main',math}],
              message:context.action==='start'?'Welcome. Every real square in this sum is nonnegative.':
                detail?'Look at term '+detail[1]+' in the displayed sum.':context.action==='predict'?'Changing the real input cannot make its square negative.':
                context.player_message==='Use just the formula on the board.'?'Use the expression already shown.':'The same sign rule applies to this term.',
              step_goal:closing?'I have understood this level.':'I understand the convention '+requests.guide+'.',
              predicted_question:'Why does this hold in round '+requests.guide+'?'});
            if(context.player_message===reuseQuestion){
              if(body.messages.length===1)reply.message='The convention is general. A statement can restrict it. Other statements need not follow it.';
              else{
                reuseRepairs++;
                reply.message='A later statement may impose \\[x\\ge0\\] as a local hypothesis while the general convention still permits every real number.';
                reply.phase='goal_confirmation';
                reply.understanding={kind:'confirm',scope:'level',level_id:context.level.id,description:'Invented by the rewrite',quote:'not a player confirmation'};
              }
            }
          }
          content = JSON.stringify(reply);
        }
        return route.fulfill({headers:cors, json:{choices:[{finish_reason:'stop', message:{content}}]}});
      }
      unexpected.push(url.origin+url.pathname);
      return route.abort();
    });

    const house = page.locator('.level-node[data-level-id="setting"]');
    const guide = page.locator('#level-dialog');
    const keys = page.locator('#ai-dialog');
    const focused = house.locator('.node-title');
    const progress = page.locator('#progress-count');
    stage = 'Browse the map and focus the first level';
    await page.goto(base.href);
    await expect(house).toBeVisible();
    await expect(page.locator('.level-node')).toHaveCount(1);
    await expect(page.locator('#next-level')).toBeInViewport({ratio:.995});
    await expect(page.locator('#map-scroll')).toBeInViewport({ratio:0.75});
    const mapBox=()=>page.locator('#map-scroll').evaluate(node=>({rect:node.getBoundingClientRect().toJSON(),scroll:[node.scrollLeft,node.scrollTop],forest:node.firstElementChild.style.transform}));
    await page.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame);});
    const priorMap=await mapBox();
    const hit=await house.boundingBox();
    const start={x:hit.x+hit.width/2,y:hit.y+hit.height/2};
    await page.mouse.move(start.x,start.y);await page.mouse.down();
    await page.mouse.move(start.x+20,start.y+15,{steps:5});await page.mouse.up();
    const dragged=await house.boundingBox();
    const dx=dragged.x-hit.x,dy=dragged.y-hit.y;
    const afterMap=await mapBox();
    assert(Math.abs(dx-20)<=5 && Math.abs(dy-15)<=5,'map drag follows screen coordinates '+JSON.stringify({dx,dy,priorMap,afterMap}));
    await expect(keys).toBeHidden();
    if(browserType===chromium){
      const cdp=await context.newCDPSession(page);
      const map=await page.locator('#map-scroll').boundingBox(),cx=map.x+map.width/2,cy=map.y+map.height/2;
      const scale=()=>page.locator('#forest').evaluate(node=>new DOMMatrix(getComputedStyle(node).transform).a);
      const before=await scale();
      const points=spread=>[{x:cx-spread,y:cy,id:1},{x:cx+spread,y:cy,id:2}];
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(20)});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(35)});
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await expect.poll(scale).toBeGreaterThan(before*1.2);
      await expect(keys).toBeHidden();await cdp.detach();
    }
    await page.locator('#next-level').tap();
    await expect(focused).toBeVisible();
    await expect(keys).toBeHidden();
    stage = 'Open AI Connection at the level entrance';
    await house.tap();
    await expect(keys).toBeVisible();
    await expect(guide).toBeHidden();
    stage = 'Verify DeepSeek by touch and resume entry';
    await expect(keys.locator('input[type="password"]')).toHaveCount(1);
    await keys.locator('#deepseek-key').fill('synthetic-deepseek');
    await keys.getByRole('button',{name:'Verify', exact:true}).tap();
    await expect(keys).toBeHidden();
    await expect(guide).toHaveAttribute('data-panel','guide');
    stage = 'Read the first Guide passage';
    const board=guide.locator('.blackboard'),speech=guide.locator('#guide-narration'),choices=guide.locator('#board-choices');
    const entries=board.locator('.board-entry'),paper=guide.locator('#messages');
    const back=guide.locator('#round-back'),forward=guide.locator('#round-forward'),input=guide.locator('#chat-input');
    const revision=()=>page.evaluate(async()=>(await window.proof2gameBrowser.request('/api/game')).progress.revision);
    const scrollTop=()=>paper.evaluate(node=>node.scrollTop);
    async function checkRoundLayout(responding){
      const boxes=await page.evaluate(()=>{
        const rotated=document.documentElement.dataset.rotated==='true';
        function box(selector){
          const r=document.querySelector(selector).getBoundingClientRect();
          return rotated?{left:r.top,right:r.bottom,top:-r.right,bottom:-r.left}:{left:r.left,right:r.right,top:r.top,bottom:r.bottom};
        }
        return ['#round-back','.round-content','#round-forward','#board-confirm','#board-predict','#chat-form'].map(box);
      });
      const [left,center,right,confirm,predict,free]=boxes;
      assert(left.right<=center.left+1 && right.left>=center.right-1,'arrows flank the active content');
      for(const arrow of [left,right]){
        assert(arrow.right-arrow.left>=43 && arrow.bottom-arrow.top>=43,'arrow has a full touch target');
        assert(Math.abs(arrow.top+arrow.bottom-center.top-center.bottom)<=3,'arrows are centered vertically beside this screen');
      }
      if(responding){
        assert(confirm.bottom<=predict.top+1 && predict.bottom<=free.top+1,'confirmation, predicted question and free input occupy three rows');
        assert(Math.abs(confirm.left-predict.left)<2 && Math.abs(confirm.right-predict.right)<2 && Math.abs(free.left-confirm.left)<2);
      }
    }
    async function firstResponses(){
      for(let i=0;i<40&&!await back.isDisabled();i++)await back.tap();
      await expect(back).toBeDisabled();await forward.tap();await expect(choices).toBeVisible();
    }
    async function latestResponses(){
      for(let i=0;i<40&&!await forward.isDisabled();i++)await forward.tap();
      await expect(forward).toBeDisabled();await expect(choices).toBeVisible();
    }
    await expect(guide.locator('#board-nav button')).toHaveCount(2);
    await expect(speech).toBeVisible();
    await expect(speech).toContainText('Every real square');
    await checkRoundLayout(false);
    await expect(entries).toHaveCount(1);
    await expect(board).not.toContainText('Welcome');
    await expect(board.locator('.katex').first()).toBeVisible();
    const display=board.locator('.rendered-equation').first();
    await expect.poll(()=>display.evaluate(node=>node.parentElement.dataset.fadeRight)).toBe('true');
    if(browserType===chromium){
      const cdp=await context.newCDPSession(page),box=await display.boundingBox();
      const rotated=device.viewport.height>device.viewport.width,cx=box.x+box.width/2,cy=box.y+box.height/2;
      const points=distance=>[{x:cx+(rotated?0:distance),y:cy+(rotated?distance:0),id:1}];
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(50)});
      for(const distance of [30,10,-10,-30,-50])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(distance)});
      await new Promise(resolve=>setTimeout(resolve,160)); // Release a stationary finger rather than fling.
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await expect.poll(()=>display.evaluate(node=>node.scrollLeft)).toBeGreaterThan(20);
      assert.equal(await scrollTop(),0,'a swipe along the formula leaves the board in place');
      await cdp.detach();
    }
    await display.evaluate(node=>{node.scrollLeft=node.scrollWidth;});
    await expect.poll(()=>display.evaluate(node=>[node.parentElement.dataset.fadeLeft,node.parentElement.dataset.fadeRight])).toEqual(['true','false']);
    await expect(choices).toBeHidden();
    await expect(guide.locator('#chat-form')).toBeHidden();
    const firstBoard=await board.textContent(),firstSpeech=await speech.textContent();
    const geometry=await page.evaluate(()=>{
      const board=document.querySelector('#messages'),voice=document.querySelector('#guide-narration');
      return [board.offsetTop+board.offsetHeight,voice.offsetTop];
    });
    assert(geometry[1]>=geometry[0]-1,'speech is below the mathematical board');
    await expect(back).toBeDisabled();await expect(forward).toBeEnabled();
    const firstRevision=await revision();
    await forward.tap();
    await expect(back).toBeEnabled();await expect(forward).toBeDisabled();
    await expect(speech).toBeHidden();
    await expect(board).toHaveText(firstBoard);
    await checkRoundLayout(true);
    assert(await display.evaluate(node=>node.scrollLeft>0),'the formula keeps its own reading position');
    await input.fill('A draft while reviewing the explanation');
    await page.setViewportSize({width:device.viewport.width,height:device.viewport.height-105});
    await expect(input).toBeInViewport({ratio:.995});await expect(guide.locator('#send-message')).toBeInViewport({ratio:.995});
    await expect(back).toBeInViewport({ratio:.995});await expect(forward).toBeInViewport({ratio:.995});
    await checkRoundLayout(true);
    await page.setViewportSize(device.viewport);
    await back.tap();
    await expect(back).toBeDisabled();await expect(speech).toHaveText(firstSpeech);await expect(speech).toBeVisible();
    await forward.tap();
    await expect(input).toHaveValue('A draft while reviewing the explanation');
    assert.equal(await revision(),firstRevision);
    const firstConfirm=await guide.locator('#board-confirm').innerText();
    const firstPrediction=await guide.locator('#board-predict').innerText();
    await expect(guide.locator('#board-confirm')).toBeInViewport({ratio:.995});
    await expect(guide.locator('#board-predict')).toBeInViewport({ratio:.995});
    await expect(guide.locator('#send-message')).toBeInViewport({ratio:.995});
    const rect=await guide.locator('#messages').evaluate(node=>[node.clientWidth,node.clientHeight]);
    assert(rect[0]>rect[1]);
    await expect(page.locator('html')).toHaveAttribute('data-rotated',String(device.viewport.height>device.viewport.width));
    stage = 'Ask a Guide question and reuse the saved answer';
    await input.evaluate(node=>{
      node.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'wei'}));
      node.value='wei';
      node.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
      node.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true}));
      node.closest('form').requestSubmit();
    });
    await expect(input).toHaveValue('wei');
    await expect(guide.locator('#send-message')).toBeDisabled();
    await input.evaluate(node=>{
      node.value='为什么';
      node.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'为什么'}));
      node.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
      node.dispatchEvent(new KeyboardEvent('keyup',{key:'Enter',bubbles:true}));
    });
    await expect(input).toHaveValue('为什么');
    await input.fill('Please explain this convention.');
    await guide.locator('#send-message').tap();
    await expect(speech).toBeVisible();
    await expect(speech).toHaveText('The same sign rule applies to this term.');
    await expect(choices).toBeHidden();
    await expect(entries).toHaveCount(1);
    await expect(entries.first()).toHaveText(firstBoard);
    const secondBoard=await board.textContent(),secondSpeech=await speech.textContent();
    const afterAnswerRevision=await revision();
    await back.tap();
    await expect(board).toHaveText(firstBoard);await expect(speech).toBeHidden();
    await expect(guide.locator('#board-confirm')).toHaveText(firstConfirm);
    await expect(guide.locator('#board-predict')).toHaveText(firstPrediction);
    await expect(forward).toBeEnabled();
    await back.tap();
    await expect(board).toHaveText(firstBoard);await expect(speech).toHaveText(firstSpeech);await expect(speech).toBeVisible();
    await forward.tap();await expect(choices).toBeVisible();
    await forward.tap();
    await expect(board).toHaveText(secondBoard);await expect(speech).toHaveText(secondSpeech);await expect(speech).toBeVisible();
    await back.tap();await expect(speech).toBeHidden();
    assert.equal(await revision(),afterAnswerRevision,'history browsing leaves the learning state untouched');
    await input.fill('Please explain this convention.');
    await guide.locator('#send-message').tap();
    await expect(board).toHaveText(secondBoard);
    await expect(speech).toBeVisible();await expect(speech).toHaveText(secondSpeech);
    await expect(choices).toBeHidden();
    await forward.tap();await expect(forward).toBeDisabled();
    await expect(input).toHaveValue('');
    await back.tap();await expect(speech).toBeVisible();
    stage = 'Read and scroll the growing mathematical board';
    for(let term=3;term<=5;term++){
      await forward.tap();
      await input.fill('Explain term '+term);
      await guide.locator('#send-message').tap();
      await expect(speech).toBeVisible();await expect(speech).toHaveText('Look at term '+term+' in the displayed sum.');
      await expect(entries).toHaveCount(1);await expect(board).toHaveText(firstBoard);
      assert(await display.evaluate(node=>node.scrollLeft>0),'a new round on the same expression preserves its horizontal position');
    }
    for(let count=2;count<=8;count++){
      await forward.tap();
      await input.fill('Consider another real input, '+count+'.');
      await guide.locator('#send-message').tap();
      await expect(entries).toHaveCount(count);
      await expect(speech).toBeVisible();
    }
    const originalEntries=await entries.allTextContents();
    assert.equal(new Set(originalEntries).size,8);
    assert.equal(originalEntries[0],firstBoard);
    assert.equal(originalEntries[0],secondBoard);
    const scrolled=await scrollTop();
    assert(scrolled>50,'new writing comes into view after the board fills');
    assert(await entries.last().evaluate(entry=>{
      const view=entry.closest('#messages');
      return entry.offsetTop>=view.scrollTop-2 && entry.offsetTop+entry.offsetHeight<=view.scrollTop+view.clientHeight+2;
    }));
    const fullRevision=await revision();
    if(browserType===chromium){
      // Swipe down along the board's local Y axis even when the whole phone layout is rotated.
      const cdp=await context.newCDPSession(page);
      const box=await paper.boundingBox(),rotated=device.viewport.height>device.viewport.width;
      const cx=box.x+box.width/2,cy=box.y+box.height/2;
      const points=distance=>[{x:cx-(rotated?distance:0),y:cy+(rotated?0:distance),id:1}];
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(-50)});
      if(!rotated)await paper.evaluate(node=>{
        window.boardSwipeEnded=false;
        node.addEventListener('scrollend',()=>{window.boardSwipeEnded=true;},{once:true});
      });
      for(const distance of [-30,-10,10,30,50])await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(distance)});
      await new Promise(resolve=>setTimeout(resolve,160));
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await expect.poll(scrollTop).toBeLessThan(scrolled-20);
      if(!rotated)await expect.poll(()=>page.evaluate(()=>window.boardSwipeEnded)).toBe(true);
      await cdp.detach();
    }else{
      await paper.focus();await page.keyboard.press('Home');
      await expect.poll(scrollTop).toBeLessThan(scrolled-20);
    }
    await expect.poll(async()=>{
      const previous=await scrollTop();
      await new Promise(resolve=>setTimeout(resolve,120));
      return Math.abs(await scrollTop()-previous);
    }).toBeLessThan(1);
    await paper.evaluate(node=>{node.scrollTop=45;});
    const reading=await scrollTop();
    await forward.tap();await expect(choices).toBeVisible();
    assert.equal(await scrollTop(),reading);
    assert.deepEqual(await entries.allTextContents(),originalEntries);
    await back.tap();await expect(speech).toBeVisible();
    assert.equal(await scrollTop(),reading);
    await paper.evaluate(node=>{node.scrollTop=0;});
    await display.evaluate(node=>{node.scrollLeft=0;});
    await expect.poll(()=>display.evaluate(node=>[node.parentElement.dataset.fadeLeft,node.parentElement.dataset.fadeRight])).toEqual(['false','true']);
    await display.evaluate(node=>{node.scrollLeft=node.scrollWidth;});
    await expect.poll(()=>display.evaluate(node=>[node.parentElement.dataset.fadeLeft,node.parentElement.dataset.fadeRight])).toEqual(['true','false']);
    assert.equal(await scrollTop(),0);
    assert.equal(await revision(),fullRevision);
    await back.tap();await expect(entries).toHaveCount(7);
    assert.deepEqual(await entries.allTextContents(),originalEntries.slice(0,7));
    await forward.tap();await expect(entries).toHaveCount(8);
    assert.deepEqual(await entries.allTextContents(),originalEntries);
    stage='Erase a side item at its recorded screen';
    assert.equal(await board.evaluate(node=>node.tagName),'UL');
    assert.equal(await board.locator(':scope > li').count(),8);
    const side=board.locator('.board-entry[data-kind="side"]').first();
    const sideText=await side.locator('.board-math').textContent();
    const activeEntries=originalEntries.filter(text=>text!==sideText);
    await expect(board.locator('[data-kind="main"] button')).toHaveCount(0);
    await forward.tap();
    const prevConfirm=await guide.locator('#board-confirm').textContent(),prevPredict=await guide.locator('#board-predict').textContent();
    await side.locator('.board-math').tap();
    await expect(board.getByRole('button',{name:'Erase',exact:true})).toBeVisible();
    await board.getByRole('button',{name:'Erase',exact:true}).tap();
    await expect(entries).toHaveCount(7);
    assert.deepEqual(await entries.allTextContents(),activeEntries);
    await expect(guide.locator('#board-confirm')).toHaveText(prevConfirm);await expect(guide.locator('#board-predict')).toHaveText(prevPredict);
    await back.tap();await expect(entries).toHaveCount(8);await expect(speech).toBeVisible();
    assert.deepEqual(await entries.allTextContents(),originalEntries);
    await expect(side.locator('.board-pick')).toBeHidden();
    await forward.tap();await expect(entries).toHaveCount(7);
    await paper.evaluate(node=>{node.scrollTop=52;});
    const sharedReading=await scrollTop();
    await input.fill(reuseQuestion);await guide.locator('#send-message').tap();
    await expect(speech).toBeVisible();await expect(entries).toHaveCount(7);
    await expect(speech).toContainText('the general convention still permits every real number');
    await expect(speech.locator('.katex')).toHaveCount(1);
    assert.equal(reuseRepairs,1);
    const latest=await page.evaluate(async()=>(await window.proof2gameBrowser.request('/api/game')).progress.levels.setting);
    assert.equal(latest.phase,'step');assert.equal(latest.understanding?.length||0,0);
    assert.equal(await scrollTop(),sharedReading,'another round on the same writing keeps its vertical position');
    assert.deepEqual(await entries.allTextContents(),activeEntries);
    stage = 'Restore a Chat draft after a map visit';
    await guide.locator('#mobile-chat').tap();
    await expect(guide).toHaveAttribute('data-panel','chat');
    await guide.locator('#chat-input').fill('A draft for this level');
    await guide.locator('#close-level-small').tap();
    await expect(guide).toBeHidden();
    await house.tap();
    await expect(guide).toHaveAttribute('data-panel','chat');
    await expect(guide.locator('#chat-input')).toHaveValue('A draft for this level');

    await guide.locator('#close-level-small').tap();
    stage = 'Save and reopen the game';
    await page.locator('#save-game').tap();
    await expect(page.locator('#save-toast')).toContainText(/save/i);
    await page.reload();
    await house.tap();
    await expect(keys).toBeHidden();
    await expect(guide).toHaveAttribute('data-panel','guide');
    await expect(entries).toHaveCount(7);
    assert.deepEqual(await entries.allTextContents(),activeEntries);
    assert(await scrollTop()>0,'reload opens the latest board entry');
    await guide.locator('#mobile-chat').tap();
    await expect(guide.locator('#chat-input')).toHaveValue('');
    stage = 'Read a text Chat reply to a drawing request';
    holdChat=Promise.withResolvers();
    await guide.locator('#chat-input').fill('Can you draw a diagram of the convention?');
    await guide.locator('#send-message').tap();
    await input.fill('Next unsent draft');
    await expect(guide.locator('#send-message')).toBeDisabled();
    await page.setViewportSize({width:device.viewport.width,height:device.viewport.height-105});
    await expect(input).toBeInViewport({ratio:.995});
    await expect(guide.locator('#send-message')).toBeInViewport({ratio:.995});
    await page.setViewportSize(device.viewport);
    holdChat.resolve();
    await expect(guide.locator('#messages')).toContainText('A synthetic chat answer.');
    await expect(input).toHaveValue('Next unsent draft');
    stage = 'Complete the first level and restore its earlier save';
    await guide.locator('#mobile-content').tap();
    await guide.locator('#understand-all').tap();
    await expect(guide).toBeHidden();
    await expect(progress).toHaveText(/^1\s*\//);
    await page.locator('#open-saves').tap();
    await page.locator('.save-record').getByRole('button',{name:/^Load /}).tap();
    await expect(progress).toHaveText(/^0\s*\//);
    await page.locator('#save-toast button').tap();
    await expect(progress).toHaveText(/^1\s*\//);
    await expect(page.locator('#save-dialog')).toBeHidden();
    stage='Branch an earlier round after visiting the next level';
    await page.locator('#next-level').tap();
    const second=page.locator('.level-node').nth(1);
    await second.tap();
    await expect(speech).toBeVisible();
    await expect(speech).toContainText('Every real square');
    await expect(entries).toHaveCount(1);
    const citedBoard=await board.textContent(),citedSpeech=await speech.textContent();
    await forward.tap();await guide.locator('#board-confirm').tap();
    await expect(guide.locator('#round-back')).toBeEnabled();
    await back.tap();await expect(choices).toBeVisible();
    await back.tap();await expect(speech).toBeVisible();
    await board.locator('a.internal-reference').first().tap();
    await expect(guide).toHaveAttribute('data-panel','content');
    await guide.locator('#mobile-guide').tap();
    await forward.tap();await expect(choices).toBeVisible();
    await forward.tap();await expect(speech).toBeVisible();
    await expect(board).not.toHaveText(citedBoard);
    await guide.locator('#mobile-back').tap();
    await expect(guide).toHaveAttribute('data-panel','guide');
    await expect(board).toHaveText(citedBoard);
    await expect(speech).toBeVisible();await expect(speech).toHaveText(citedSpeech);
    await guide.locator('#close-level-small').tap();
    await page.locator('#map-scroll').focus();
    for(let i=0;i<6;i++)await page.keyboard.press('-');
    await house.tap();await house.tap();
    await guide.locator('#mobile-guide').tap();
    await firstResponses();
    await expect(choices).toBeVisible();
    rejectPrediction=true;
    await guide.locator('#board-predict').tap();
    await expect(guide.locator('#level-error')).toBeVisible();
    await expect(progress).toHaveText(/^1\s*\//);
    await expect(board).toHaveText(firstBoard);
    await latestResponses();
    assert.deepEqual(await entries.allTextContents(),activeEntries);
    await firstResponses();
    rejectPrediction=false;
    await guide.locator('#board-predict').tap();
    await expect(speech).toBeVisible();
    await expect(speech).toHaveText('Changing the real input cannot make its square negative.');
    await expect(entries).toHaveCount(2);
    await expect(entries.first()).toHaveText(firstBoard);
    assert(!originalEntries.includes(await entries.last().textContent()),'only the new route remains');
    await expect(progress).toHaveText(/^0\s*\//);
    await firstResponses();
    await input.fill('Use just the formula on the board.');await guide.locator('#send-message').tap();
    await expect(speech).toBeVisible();await expect(speech).toHaveText('Use the expression already shown.');
    await expect(entries).toHaveCount(1);await expect(board).toHaveText(firstBoard);
    await expect(choices).toBeHidden();
    await forward.tap();
    await guide.locator('#board-confirm').tap();
    await expect(guide).toBeHidden();
    await expect(progress).toHaveText(/^1\s*\//);
    stage='Confirm or cancel a level restart';
    await page.locator('#map-scroll').focus();
    for(let i=0;i<6;i++)await page.keyboard.press('-');
    await house.tap();await house.tap();
    await guide.locator('#mobile-content').tap();
    await guide.locator('#restart-level').tap();
    await page.locator('#cancel-restart').tap();
    await expect(progress).toHaveText(/^1\s*\//);
    await guide.locator('#restart-level').tap();
    await page.locator('#confirm-restart').tap();
    await expect(speech).toBeVisible();
    await expect(speech).toContainText('Every real square');
    await expect(entries).toHaveCount(1);
    await expect(progress).toHaveText(/^0\s*\//);
    await expect(page.locator('.level-node')).toHaveCount(1);
    assert.equal(requests.verification, 1);
    assert(requests.guide >= 2);
    assert.equal(requests.chat, 1);
    assert.deepEqual(unexpected, []);
    assert.deepEqual(pageErrors, []);
    console.log(browserType.name()+' '+browser.version()+': exported phone layout, DeepSeek setup, Guide, Chat, draft and saves passed');
  } catch (error) {
    const screen = page && await page.evaluate(() => ({
      dialogs: [...document.querySelectorAll('dialog[open]')].map(dialog=>dialog.id),
      panel: document.querySelector('#level-dialog')?.dataset.panel,
      map: ['#map-scroll','.level-node'].flatMap(selector=>[...document.querySelectorAll(selector)].map(node=>{
        const rect=node.getBoundingClientRect(),hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
        return {id:node.id||node.dataset.levelId,position:[rect.x,rect.y,rect.width,rect.height],hit:hit?.id||hit?.tagName};
      })),
      providers: [...document.querySelectorAll('.provider-connection')].map(form=>({
        input:form.querySelector('input').id, state:form.querySelector('.provider-status').dataset.state
      })),
      errors: [...document.querySelectorAll('[role="alert"]:not([hidden])')].map(node=>node.textContent),
      verificationEvents: window.verificationEvents
    })).catch(diagnosticError=>({error:String(diagnosticError)}));
    console.error(JSON.stringify({browser:browserType.name(), version:browser.version(), stage,
      requests, pageErrors, unexpected, failedRequests, screen}, null, 2));
    throw error;
  } finally {
    await browser.close();
  }
}

(async () => {
  for(const [browser,device] of [[chromium,devices['Pixel 7']],[webkit,devices['iPhone 13']]]){
    await check(browser,device);
    await check(browser,{...device,viewport:{width:device.viewport.height,height:device.viewport.width}});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
