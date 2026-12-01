// Opt-in local acceptance for an exported site. The validated key stays in an ephemeral browser context.
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const {webkit} = require('playwright');

async function main() {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key || !process.argv[2]) throw new Error('Supply an exported site path and DEEPSEEK_API_KEY.');
  const site = await fs.realpath(process.argv[2]);
  const game = JSON.parse(await fs.readFile(path.join(site,'game.json'),'utf8'));
  if (game.model !== 'deepseek-flash') throw new Error('Unexpected export model.');
  const types = {'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html',
    '.json':'application/json','.woff':'font/woff','.woff2':'font/woff2','.png':'image/png','.webp':'image/webp'};
  let credentialLeak = false;
  const server = http.createServer(async (request, response) => {
    try {
      if (request.headers.authorization || request.url.includes(key)) credentialLeak = true;
      const relative = decodeURIComponent(new URL(request.url,'http://localhost').pathname).slice(1) || 'index.html';
      const filename = await fs.realpath(path.join(site, relative));
      if (!filename.startsWith(site+path.sep)) throw new Error();
      const body = await fs.readFile(filename);
      if (body.includes(key)) credentialLeak = true;
      response.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream'});
      response.end(body);
    } catch {response.writeHead(404).end();}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  let browser, stage = 'launch local WebKit';
  const checks = {verification:0, guide:0, chat:0};
  const statuses = [];
  try {
    browser = await webkit.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(90_000);
    const base = 'http://127.0.0.1:'+server.address().port;
    page.on('request', request=>{
      const url = new URL(request.url());
      if (url.origin!==base && url.href!=='https://api.deepseek.com/chat/completions') credentialLeak = true;
      if (url.origin===base || request.method()!=='POST') return;
      if (request.headers().authorization!=='Bearer '+key) credentialLeak = true;
      const body = request.postDataJSON();
      if (body.model!==game.model) credentialLeak = true;
      const prompt = body.messages[0].content;
      if (prompt==='Reply with OK.') checks.verification++;
      else if (typeof prompt==='object' && prompt[0]?.text?.startsWith('Respond to')) checks.chat++;
      else checks.guide++;
    });
    page.on('response',res=>{if(res.url()==='https://api.deepseek.com/chat/completions')statuses.push(res.status());});
    await page.goto(base);
    await page.locator('.level-node').first().waitFor();
    stage = 'verify key from AI Connection';
    await page.locator('#connection-check').click();
    await page.locator('#deepseek-key').fill(key);
    await page.locator('#ai-dialog').getByRole('button',{name:'Verify',exact:true}).click();
    await page.waitForFunction(()=>{
      const provider=window.proof2gameBrowser?.connection().providers.deepseek;
      return ['verified','failed','invalid_key','balance'].includes(provider?.state);
    });
    if(!await page.evaluate(()=>window.proof2gameBrowser.connection().authenticated))throw new Error();
    await page.locator('#close-ai').click();
    stage = 'receive Guide opening';
    await page.locator('#next-level').click();
    await page.locator('.level-node').first().click();
    await page.locator('.blackboard').waitFor();
    const board = page.locator('.blackboard');
    const opening=await board.textContent(),speech=page.locator('#guide-narration');
    const entries=board.locator(':scope > li'),firstItems=await entries.locator('.board-math').allTextContents();
    if (!opening.trim() || !(await speech.innerText()).trim()) throw new Error();
    await page.locator('#round-forward').click();
    if(!await page.locator('#round-forward').isDisabled())throw new Error();
    if(await speech.isVisible()||await board.textContent()!==opening)throw new Error();
    for(const id of ['board-confirm','board-predict']) if (!(await page.locator('#'+id).innerText()).trim()) throw new Error();
    stage = 'receive a second Guide round on the same board';
    await page.locator('#board-predict').click();
    await speech.waitFor();
    const secondItems=await entries.locator('.board-math').allTextContents();
    if(!firstItems.length||secondItems.some(text=>!text.trim())||
      firstItems.some((text,index)=>text!==secondItems[index]))throw new Error();
    await page.locator('#round-back').click();
    if(await entries.count()!==firstItems.length||await board.textContent()!==opening||await speech.isVisible())throw new Error();
    await page.locator('#round-forward').click();
    if(await entries.count()!==secondItems.length||!await speech.isVisible())throw new Error();
    stage = 'receive a typed follow-up using the existing board';
    await page.locator('#round-forward').click();
    await page.locator('#chat-input').fill('Using the mathematics already visible here, explain one point in a single sentence. Please leave the blackboard unchanged.');
    await page.locator('#send-message').click();await speech.waitFor();
    if(!(await speech.innerText()).trim()||JSON.stringify(await entries.locator('.board-math').allTextContents())!==JSON.stringify(secondItems))throw new Error();
    stage = 'receive text Chat response';
    await page.locator('#mobile-chat').click();
    await page.locator('#chat-input').fill('Can you draw the relation in this example? Please explain it briefly in words.');
    await page.locator('#send-message').click();
    await page.locator('.chat-message.assistant .message-body').waitFor();
    stage = 'check restored messages and credential boundaries';
    await page.reload();
    const restored = await page.evaluate(async () => {
      const engine = window.proof2gameBrowser;
      if (!engine) return null;
      return {verified:engine.connection().authenticated, save:await engine.request('/api/save/export')};
    }).catch(()=>null);
    await page.waitForFunction(()=>Boolean(window.proof2gameBrowser));
    const result=restored || await page.evaluate(async()=>({verified:window.proof2gameBrowser.connection().authenticated,
      save:await window.proof2gameBrowser.request('/api/save/export')}));
    const lesson=result.save.progress.levels[game.levels[0].id];
    const turns=lesson?.messages.filter(m=>m.role==='assistant'&&Array.isArray(m.board)&&m.content?.trim())||[];
    if (!result.verified || turns.length<3 || turns.slice(1).some(m=>m.source_excerpt) ||
        !lesson?.messages.some(m=>m.board?.some(item=>['main','side'].includes(item.kind)&&item.math.trim())) ||
        !lesson.chat?.messages.some(m=>m.role==='assistant') || JSON.stringify(result.save).includes(key) ||
        credentialLeak || !checks.verification || !checks.guide || !checks.chat || !statuses.includes(200)) throw new Error();
    console.log(JSON.stringify({browser:'WebKit',version:browser.version(),origin:'loopback',provider:'api.deepseek.com',
      model:game.model,opening:turns[0].source_excerpt?'manuscript excerpt':'generated',requests:checks,restored:true,credentialChecks:'passed'}));
  } catch {
    // Playwright diagnostics may include form input. Report only the stage and HTTP status codes.
    throw new Error('Local live check failed during '+stage+' (provider HTTP '+statuses.join(',')+').');
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
