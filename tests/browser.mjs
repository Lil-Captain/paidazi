// Run with node tests/browser.mjs. Uses an isolated in-memory service and three browser profiles.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { buildServer } from '../server.js';

mkdirSync('.test-results', { recursive: true });
const server = buildServer();
server.listen(0, '0.0.0.0');
await once(server, 'listening');
const url = 'http://127.0.0.1:' + server.address().port;
let browser;
const errors = [];

async function player(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, locale: 'zh-CN' });
  page.setDefaultTimeout(5000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return page;
}
async function snapshot(page, name) {
  await page.waitForTimeout(280);
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    '页面溢出 ' + name
  );
  await page.screenshot({ path: '.test-results/' + name + '.png', fullPage: true });
}
const click = (page, act) =>
  page
    .locator('[data-act="' + act + '"]')
    .first()
    .click();
async function rename(page, name, avatar) {
  await click(page, 'edit');
  await page.locator('[data-act=avatar]').nth(avatar).click();
  await page.fill('#nickname', name);
  await page.click('#edit-form .wide');
  await page.locator('dialog').waitFor({ state: 'hidden' });
}
async function scores(page, expected) {
  await page.waitForFunction(
    (values) =>
      [...document.querySelectorAll('.player .score')].map((el) => Number(el.textContent)).join(',') ===
      values.join(','),
    expected
  );
}
const playerButton = (page, name, action) =>
  page
    .locator('.player')
    .filter({ hasText: name })
    .locator('[data-act=' + action + ']')
    .last();

try {
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome', headless: true });
  const a = await player(1366, 800),
    b = await player(390, 844),
    c = await player(360, 720);
  await a.goto(url);
  await snapshot(a, 'home');
  await rename(a, '橘猫', 0);
  await click(a, 'create');
  const img = a.locator('.invitation img');
  await img.waitFor();
  const png = PNG.sync.read(await img.screenshot());
  const qr = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(qr, '二维码可解码');
  const invite = new URL(qr.data);
  assert.equal(invite.pathname, new URL(a.url()).pathname);
  const code = invite.pathname.slice(3);
  console.log('二维码解码成功', invite.href);
  await b.goto(invite.href);
  await snapshot(b, 'scan');
  await rename(b, '小狗', 1);
  await click(b, 'enter');
  await c.goto(url);
  await rename(c, '小熊猫', 2);
  await click(c, 'join');
  await c.fill('#code', code);
  await c.click('#join-form .wide');
  for (const page of [a, b, c]) await scores(page, [0, 0, 0]);
  assert.equal(await a.locator('.invitation img').count(), 1);
  console.log('扫码和房间号入座成功');
  await playerButton(b, '橘猫', 'pay').click();
  await b.click('[data-act=preset][data-id="20"]');
  await b.fill('#note', '第一局');
  await snapshot(b, 'single');
  await b.click('#send');
  for (const page of [a, b, c]) await scores(page, [20, 0, -20]);
  assert.equal(await a.locator('.invitation img').count(), 0);
  await click(a, 'pay');
  await a.fill('#uniform', '5');
  await click(a, 'apply');
  await a.locator('[data-to]').last().fill('7');
  await a.fill('#note', '第二局');
  await snapshot(a, 'batch');
  await a.click('#send');
  for (const page of [a, b, c]) {
    await scores(page, [8, 5, -13]);
    assert.equal(await page.locator('.movement').count(), 3);
  }
  await snapshot(a, 'live');
  await snapshot(b, 'live_mobile');
  await snapshot(c, 'compact');
  console.log('单人和批量给分已同步');
  await b.locator('#filter').selectOption({ label: '小熊猫' });
  await b.waitForFunction(() => document.querySelectorAll('.record').length === 1);
  await b.locator('#filter').selectOption('0');
  await b.waitForFunction(() => document.querySelectorAll('.record').length === 2);
  await playerButton(c, '小狗', 'interact').click();
  await c.click('[data-kind=egg]');
  await a.waitForSelector('.bubble');
  assert.match(await a.textContent('.bubble'), /小熊猫.*鸡蛋.*小狗/);
  await playerButton(a, '小熊猫', 'interact').click();
  await a.click('[data-kind=flower]');
  await c.locator('.bubble').filter({ hasText: '花' }).waitFor();
  await click(a, 'undo');
  await click(a, 'confirm-undo');
  for (const page of [a, b, c]) await scores(page, [20, 0, -20]);
  await rename(c, '小兔', 3);
  await b.locator('.player').filter({ hasText: '小兔' }).waitFor();
  await b.reload();
  await scores(b, [20, 0, -20]);
  await c.goto(url);
  await click(c, 'history');
  await c.click('.history-item');
  await scores(c, [20, 0, -20]);
  const ids = await a.evaluate(async () => {
    const endpoint = '/api/rooms/' + location.pathname.split('/').pop();
    const state = await (await fetch(endpoint)).json();
    const to = state.players.find((p) => p.score === 0).id;
    return Promise.all(
      Array.from({ length: 35 }, async (_, i) => {
        const r = await fetch(endpoint + '/pay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: [{ to, points: 1 }], request: 'page-test-id-' + i }),
        });
        return (await r.json()).id;
      })
    );
  });
  assert.equal(new Set(ids).size, 35);
  for (const page of [a, b, c]) await scores(page, [35, -15, -20]);
  await click(b, 'ledger-older');
  await b.waitForFunction(() => document.querySelectorAll('.record').length === 7);
  await click(b, 'ledger-newer');
  await b.waitForFunction(() => document.querySelectorAll('.record').length === 30);
  console.log('并发写入与手机明细翻页通过');
  await click(a, 'options');
  await click(a, 'end');
  await click(a, 'confirm-end');
  for (const page of [a, b, c]) {
    await page.getByText('最终得分').waitFor();
    assert.equal(await page.locator('[data-act=pay]').count(), 0);
  }
  console.log('筛选、互动、撤销、改名、刷新、历史记录和结束牌局通过');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
