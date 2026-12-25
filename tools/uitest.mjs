// Click-through test of the page: begin, switch camera, reach the end card, ride again.
import { createRequire } from 'node:module';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { startServer, ROOT } from './serve.mjs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }
const { server, port } = await startServer(0);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true });
await page.route('https://cdn.jsdelivr.net/npm/three@*/**', async (route) => {
  const rel = new URL(route.request().url()).pathname.replace(/^\/npm\/three@[^/]+\//, '');
  const file = path.join(ROOT, 'node_modules/three', rel);
  if (!existsSync(file)) return route.fulfill({ status: 404, body: 'missing' });
  route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: await readFile(file) });
});
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await page.route(/youtube(-nocookie)?\.com/, (r) => r.abort()); // the built-in music takes over
const problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels|ERR_FAILED/.test(m.text())) problems.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
const mods = process.argv[2] || 'sky,train,audio,director,post,ui';
await page.goto(`http://127.0.0.1:${port}/index.html?q=low&modules=${mods}`);
await page.waitForFunction(() => window.__bl?.ready, null, { timeout: 180000 });
const st = () => page.evaluate(() => ({ state: __bl.ctx.app.state, mode: __bl.ctx.shared.director?.mode, audio: __bl.ctx.shared.audio?.context?.state, muted: __bl.ctx.app.muted, paused: __bl.ctx.app.paused }));
console.log('loaded', await st());
await page.click('[data-act="begin"]');
await page.waitForTimeout(1500);
console.log('after begin', await st());
await page.screenshot({ path: 'shots/ui_riding.png' });
const cams = await page.$$eval('[data-cam]', (els) => els.map((e) => e.dataset.cam + ':' + (e.offsetParent !== null)));
console.log('cams', cams.join(' '));
// open the camera menu if the chips are hidden, then choose the window seat
const visible = await page.$eval('[data-cam="seat"]', (e) => e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden');
if (!visible) { const t = await page.$('[data-act="cams"], [data-act="camera"], [data-act="menu"]'); if (t) await t.click(); await page.waitForTimeout(400); }
await page.click('[data-cam="seat"]', { timeout: 5000 }).catch((e) => console.log('seat click failed', e.message.slice(0, 200)));
await page.waitForTimeout(800);
console.log('after seat', await st());
await page.screenshot({ path: 'shots/ui_seat.png' });
// drag to look
await page.mouse.move(400, 200); await page.mouse.down(); await page.mouse.move(300, 220, { steps: 4 }); await page.mouse.up();
// jump to the end of the ride
await page.evaluate(() => __bl.ctx.app.setCamera('cinematic'));
await page.evaluate(() => { const a = __bl.ctx.app; if (a.seek) a.seek(64); else if (__bl.seek) __bl.seek(64); });
await page.waitForFunction(() => __bl.ctx.app.state === 'ended', null, { timeout: 120000 }).catch(() => console.log('never reached ended'));
await page.waitForTimeout(1500);
console.log('end', await st());
await page.screenshot({ path: 'shots/ui_end.png' });
await page.click('[data-act="replay"]', { timeout: 5000 }).catch((e) => console.log('replay click failed', e.message.slice(0, 200)));
await page.waitForTimeout(800);
console.log('after replay', await st(), 'time', await page.evaluate(() => __bl.info?.().time));
console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console problems');
await browser.close(); server.close();
