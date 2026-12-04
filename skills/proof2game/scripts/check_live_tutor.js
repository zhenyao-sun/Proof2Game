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
  const checks = {verification:0, questions:0};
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
      else checks.questions++;
    });
    page.on('response',res=>{if(res.url()==='https://api.deepseek.com/chat/completions')statuses.push(res.status());});
    await page.goto(base);
    await page.locator('.level-node').first().waitFor();
    stage = 'verify key from AI Connection';
    await page.locator('#map-settings-toggle').click();
    await page.locator('#connection-check').click();
    await page.locator('#deepseek-key').fill(key);
    await page.locator('#ai-dialog').getByRole('button',{name:'Verify',exact:true}).click();
    await page.waitForFunction(()=>{
      const provider=window.proof2gameBrowser?.connection().providers.deepseek;
      return ['verified','failed','invalid_key','balance'].includes(provider?.state);
    });
    if(!await page.evaluate(()=>window.proof2gameBrowser.connection().authenticated))throw new Error();
    await page.locator('#close-ai').click();
    stage = 'ask about the first sentence';
    await page.locator('#next-level').click();
    await page.locator('.level-node').first().click();
    await page.locator('.reader-question').first().click();
    await page.locator('#reader-message').fill('Explain the selected sentence in everyday terms.');
    await page.locator('#reader-send').click();
    await page.locator('.reader-message:not(.reader-message-user)').first().waitFor();
    stage = 'check restored conversation and credential boundaries';
    await page.reload();
    await page.locator('.reader-question').first().click();
    await page.locator('.reader-message:not(.reader-message-user)').first().waitFor();
    const result = await page.evaluate(async () => ({
      verified:window.proof2gameBrowser.connection().authenticated,
      save:await window.proof2gameBrowser.request('/api/save/export')
    }));
    const turn = result.save.progress.levels[game.levels[0].id].turns[0];
    if (!result.verified || turn.sentence !== 0 || !turn.answer?.trim() ||
        JSON.stringify(result.save).includes(key) || credentialLeak || !checks.verification ||
        checks.questions !== 1 || !statuses.includes(200)) throw new Error();
    console.log(JSON.stringify({browser:'WebKit',version:browser.version(),origin:'loopback',provider:'api.deepseek.com',
      model:game.model,requests:checks,restored:true,credentialChecks:'passed'}));
  } catch {
    // Playwright diagnostics may include form input. Report only the stage and HTTP status codes.
    throw new Error('Local live check failed during '+stage+' (provider HTTP '+statuses.join(',')+').');
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
