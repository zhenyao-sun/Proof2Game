// Exercise an actual static export, with synthetic replies from the provider.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium, webkit, devices} = require('playwright');
const {expect} = require('playwright/test');
const site = path.resolve(process.argv[2]);
const base = new URL('https://example.test/games/synthetic/');
const mime = {'.mjs':'text/javascript', '.js':'text/javascript', '.css':'text/css',
  '.html':'text/html', '.json':'application/json', '.woff2':'font/woff2', '.woff':'font/woff'};
const cors = {'access-control-allow-origin':'*', 'access-control-allow-headers':'authorization,content-type',
  'access-control-allow-methods':'POST, OPTIONS'};

async function check(type, device) {
  const browser = await type.launch();
  try {
    const context = await browser.newContext({...device, locale:'en-US', reducedMotion:'reduce'});
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const game = JSON.parse(await fs.readFile(path.join(site,'game.json'),'utf8'));
    const index = JSON.parse(await fs.readFile(path.join(site,'reading-sentences.json'),'utf8'));
    const level = game.levels[0];
    const problems = [], turns = [];
    page.on('pageerror', error => problems.push(error.message));
    await context.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === base.origin && url.pathname.startsWith(base.pathname)) {
        assert.equal(request.headers().authorization, undefined);
        const file = path.resolve(site, decodeURIComponent(url.pathname.slice(base.pathname.length)) || 'index.html');
        assert(file.startsWith(site + path.sep));
        return route.fulfill({body:await fs.readFile(file), contentType:mime[path.extname(file)] || 'application/octet-stream'});
      }
      assert.equal(url.href, 'https://api.deepseek.com/chat/completions');
      if (request.method() === 'OPTIONS') return route.fulfill({status:204,headers:cors});
      const body = request.postDataJSON();
      assert.equal(body.model,'deepseek-flash');
      assert.equal(request.headers().authorization,'Bearer synthetic-browser-key');
      const verifying = body.messages[0].content === 'Reply with OK.';
      if (!verifying) turns.push(body.messages);
      return route.fulfill({headers:cors,json:{choices:[{message:{content:verifying ? 'OK' : 'A synthetic explanation.'}}]}});
    });
    const $ = selector => page.locator(selector);
    const rows = $('.reader-sentence');
    const open = () => page.goto(new URL('?level=' + encodeURIComponent(level.id), base).href);
    async function ask(number, question) {
      await rows.nth(number).locator('.reader-question').click();
      await $('#reader-message').fill(question);
      await $('#reader-send').click();
    }

    await page.goto(base.href);
    await expect($('.level-node').first()).toBeVisible();
    await $('#map-settings-toggle').click();
    await expect($('#map-settings')).toBeVisible();
    await open();
    await expect(rows).toHaveCount(1);
    await expect($('#ai-dialog')).not.toBeVisible();
    await ask(0,'Explain this sentence.');
    await expect($('#ai-dialog')).toBeVisible();
    assert.equal(turns.length,0);
    await $('#deepseek-key').fill('synthetic-browser-key');
    await $('#ai-dialog').getByRole('button',{name:'Verify',exact:true}).click();
    await page.waitForFunction(()=>window.proof2gameBrowser.connection().authenticated);
    await expect($('#ai-dialog')).not.toBeVisible();
    await expect($('.reader-message:not(.reader-message-user)')).toHaveCount(1);
    await page.reload();
    await expect(rows).toHaveCount(1);
    const count = index.levels[level.id].length;
    if (count > 1) {
      await rows.first().locator('.reader-understand').click();
      await expect(rows).toHaveCount(2);
      await ask(1,'Explain the selected sentence now.');
      await expect($('.reader-message:not(.reader-message-user)')).toHaveCount(2);
      assert.match(turns[1].at(-1).content,/sentence 2/);
      assert.match(turns[1].at(-3).content,/sentence 1/);
      const back = $('#reader-back');
      if (await page.evaluate(()=>window.innerWidth <= 760)) {
        await back.click();
        await expect(rows.nth(1)).toBeVisible();
      }
    }
    assert.match(turns[0].at(-1).content,/sentence 1/);
    const save = await page.evaluate(()=>window.proof2gameBrowser.request('/api/save/export'));
    assert.equal(save.progress.levels[level.id].turns.length, turns.length);
    assert.doesNotMatch(JSON.stringify(save), /synthetic-browser-key/);
    await $('#reader-back').click();
    await $('#map-settings-toggle').click();
    await $('#language-map').selectOption('中文');
    await expect(page.locator('html')).toHaveAttribute('lang','zh-CN');
    await open();
    await expect(rows.first().getByRole('button',{name:'提问',exact:true})).toBeVisible();
    assert.deepEqual(problems,[]);
    console.log(JSON.stringify({browser:type.name(), questions:turns.length, reading:true, restored:true}));
  } finally {
    await browser.close();
  }
}

(async () => {
  await check(webkit, devices['iPhone 15']);
  await check(chromium, devices['Pixel 7']);
})().catch(error => {console.error(error); process.exitCode=1;});
