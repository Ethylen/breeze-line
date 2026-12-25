// Click-through test of the page: loading screen, title and destination picker, begin, switch camera, place
// caption, end card, ride again, then change destination (the page reloads on the other ride).
//
//   node tools/uitest.mjs                                  the coast, a light set of modules
//   node tools/uitest.mjs --route leman                    Lausanne -> Genève
//   node tools/uitest.mjs sky,train,director,ui --route leman --size 390x844
//
// Options: [modules] (first bare argument, or --modules a,b; "all" loads everything)  --route coast|leman
//          --size WxH (default 844x390, a phone held sideways)  --q low|medium|high  --noswitch (skip the reload)
//          --out dir (default shots/ui)
// Screenshots go to <out>/<route>_<step>.png.
import { createRequire } from 'node:module';
import path from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { startServer, ROOT } from './serve.mjs';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const args = {}, bare = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (!a.startsWith('--')) { bare.push(a); continue; }
  const k = a.slice(2);
  if (k.includes('=')) { const [n, ...v] = k.split('='); args[n] = v.join('='); }
  else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[k] = argv[++i];
  else args[k] = true;
}
const ROUTES = ['coast', 'leman'];
const route = ROUTES.includes(args.route) ? args.route : ROUTES.includes(bare[1]) ? bare[1] : 'coast';
const other = ROUTES.find((r) => r !== route);
const mods = args.modules || bare[0] || 'sky,train,audio,director,post,ui';
const [W, H] = String(args.size || '844x390').split('x').map(Number);
// software WebGL with every module loaded draws a frame every few seconds, and a click waits for frames
const CLICK_MS = 30000;
const dir = path.resolve(ROOT, typeof args.out === 'string' ? args.out : 'shots/ui');
mkdirSync(dir, { recursive: true });
const shot = (page, step, r = route) => page.screenshot({ path: path.join(dir, `${r}_${step}.png`) });

const { server, port } = await startServer(0);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1, hasTouch: true });
await page.route('https://cdn.jsdelivr.net/npm/three@*/**', async (r) => {
  const rel = new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+\//, '');
  const file = path.join(ROOT, 'node_modules/three', rel);
  if (!existsSync(file)) return r.fulfill({ status: 404, body: 'missing' });
  r.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: await readFile(file) });
});
await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
await page.route(/youtube(-nocookie)?\.com/, (r) => r.abort()); // the built-in music takes over
const problems = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/ReadPixels|ERR_FAILED/.test(m.text())) problems.push(m.text().slice(0, 300)); });
page.on('pageerror', (e) => problems.push('pageerror ' + e.message));
let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };

// What the loading screen says (read as soon as the document is parsed, long before the 3D is ready).
const loaderText = () => page.evaluate(() => {
  const vis = (e) => !!e && getComputedStyle(e).display !== 'none';
  const l = document.getElementById('loader');
  return {
    route: document.documentElement.dataset.route,
    title: document.title,
    kicker: [...l.querySelectorAll('.bl-kicker')].filter(vis).map((e) => e.textContent.replace(/\s+/g, ' ').trim()),
    sub: [...l.querySelectorAll('.bl-sub')].filter(vis).map((e) => e.textContent.trim()),
  };
});

const query = `q=${args.q || 'low'}${mods === 'all' ? '' : `&modules=${mods}`}`;
await page.goto(`http://127.0.0.1:${port}/index.html?route=${route}&${query}`, { waitUntil: 'domcontentloaded' });
const lt = await loaderText();
console.log('loading screen', JSON.stringify(lt));
check(lt.route === route && lt.kicker.length === 1 && lt.sub.length === 1, `loading screen shows one ride: ${lt.kicker[0]}`);
await shot(page, 'loading');
await page.waitForFunction(() => window.__bl?.ready, null, { timeout: 240000 });
const st = () => page.evaluate(() => ({ state: __bl.ctx.app.state, mode: __bl.ctx.shared.director?.mode, shot: __bl.ctx.shared.director?.shot, audio: __bl.ctx.shared.audio?.context?.state, muted: __bl.ctx.app.muted, paused: __bl.ctx.app.paused }));
console.log('loaded', await st(), 'failed modules:', await page.evaluate(() => __bl.failed.join(',') || 'none'));

// the controls of the title screen fade in after the name: wait until they are fully there
const titleReady = () => page.waitForFunction(() => { const b = document.querySelector('.bl-title [data-act="begin"]'); return b && +getComputedStyle(b).opacity > 0.98; }, null, { timeout: 30000 })
  .then(() => page.waitForTimeout(900)).catch(() => console.log('the title controls never appeared'));

// ---- title screen and destination picker
await titleReady();
const title = await page.evaluate(() => {
  const t = document.querySelector('.bl-title');
  const inView = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1; };
  return {
    kicker: t.querySelector('.bl-kicker').textContent.replace(/\s+/g, ' ').trim(), sub: t.querySelector('.bl-sub').textContent,
    dests: [...t.querySelectorAll('[data-dest]')].map((b) => ({ id: b.dataset.dest, current: b.getAttribute('aria-pressed') === 'true', inView: inView(b), text: b.querySelector('.bl-dest-line').textContent.replace(/\s+/g, ' ') })),
    ctaInView: inView(t.querySelector('[data-act="begin"]')), docTitle: document.title,
    overlap: (() => { const a = t.querySelector('.bl-dest').getBoundingClientRect(), b = t.querySelector('[data-act="begin"]').getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; })(),
  };
});
console.log('title', JSON.stringify(title));
check(title.dests.length === 2 && title.dests.every((d) => d.inView) && title.ctaInView, 'destination picker and Begin are on screen');
check(title.dests.filter((d) => d.current).map((d) => d.id).join() === route, `the loaded ride (${route}) is the marked destination`);
check(!title.overlap, 'the picker and Begin do not overlap');
await shot(page, 'title');

// ---- the ride
const tBegin = Date.now();
await page.click('[data-act="begin"]');
console.log(`Begin click took ${Date.now() - tBegin} ms`);
await page.waitForTimeout(1500);
console.log('after begin', await st());
await shot(page, 'riding');
const cams = await page.$$eval('.bl-hud [data-cam]', (els) => els.map((e) => e.dataset.cam + '=' + e.textContent.replace(/^\d/, '').trim()));
console.log('cams', cams.join(' | '));
const hudState = () => page.evaluate(() => {
  const ui = document.getElementById('ui'), hud = document.querySelector('.bl-hud'), b = document.querySelector('.bl-hud [data-cam="seat"]');
  const r = b.getBoundingClientRect(), cs = getComputedStyle(hud), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { idle: ui.classList.contains('is-idle'), visibility: cs.visibility, opacity: +(+cs.opacity).toFixed(2), hit: hit ? hit.tagName + '.' + hit.className : null, time: +(__bl.info?.().time ?? NaN).toFixed?.(2) };
});
const tClick = Date.now();
const hud0 = await hudState();
console.log('hud before the click', JSON.stringify(hud0), `${Date.now() - tBegin} ms after Begin`);
// (the HUD hides by itself after a few seconds, but not before it has been on screen for a number of frames)
check(!hud0.idle && hud0.visibility === 'visible', 'the ride HUD is still on screen when the first frames are slow');
const row = await page.evaluate(() => { const n = document.querySelector('.bl-hud .bl-cams'), w = n.parentNode; return { cut: n.lastElementChild.getBoundingClientRect().right - 12 > innerWidth, left: w.classList.contains('can-left'), right: w.classList.contains('can-right') }; });
check(row.cut ? row.right && !row.left : !row.right && !row.left, `camera row: ${row.cut ? 'wider than the screen, the hint shows on the right' : 'fits, no scroll hint'}`);
await page.click('.bl-hud [data-cam="seat"]', { timeout: CLICK_MS }).catch(async (e) => console.log('seat click failed', e.message.slice(0, 200), JSON.stringify(await hudState()), `${Date.now() - tClick} ms`));
await page.waitForFunction(() => __bl.ctx.shared.director?.mode === 'seat', null, { timeout: 10000 }).catch(() => {});
await page.waitForTimeout(500);
const s1 = await st();
check(s1.mode === 'seat', 'camera switched to the window seat');
await shot(page, 'seat');
// drag to look
await page.mouse.move(400, 200); await page.mouse.down(); await page.mouse.move(300, 220, { steps: 4 }); await page.mouse.up();
await page.evaluate(() => __bl.ctx.app.setCamera('cinematic'));

// ---- place captions (rides that have chapters)
const places = await page.evaluate(() => (__bl.ctx.shared.ui?.places || []).map((p) => ({ t0: +p.t0.toFixed(1), t1: +p.t1.toFixed(1), name: p.name, kicker: p.kicker })));
console.log('places', JSON.stringify(places));
if (places.length) {
  await page.evaluate((t) => __bl.ctx.app.seek(t), places[0].t0 + 0.2);
  await page.waitForFunction(() => document.querySelector('.bl-caption.is-on'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(900);
  const cap = await page.evaluate(() => { const c = document.querySelector('.bl-caption'); return { on: c.classList.contains('is-on'), text: c.textContent }; });
  check(cap.on && cap.text.includes(places[0].name), `place caption: ${cap.text}`);
  await shot(page, 'place');
}

// ---- end card
await page.evaluate(() => __bl.ctx.app.seek(64));
await page.waitForFunction(() => __bl.ctx.app.state === 'ended', null, { timeout: 120000 }).catch(() => console.log('never reached ended'));
await page.waitForTimeout(2200);
const end = await page.evaluate(() => {
  const e = document.querySelector('.bl-end');
  const inView = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.top >= -1 && r.bottom <= innerHeight + 1; };
  const sub = e.querySelector('.bl-sub');
  return { subShown: getComputedStyle(sub).display !== 'none' && inView(sub) && sub.getBoundingClientRect().bottom <= e.querySelector('[data-act="replay"]').getBoundingClientRect().top + 1,
    name: e.querySelector('.bl-end-name').textContent, sub: sub.textContent, dests: [...e.querySelectorAll('[data-dest]')].map((b) => inView(b)), replay: inView(e.querySelector('[data-act="replay"]')) };
});
console.log('end', await st(), JSON.stringify(end));
check(end.replay && end.dests.length === 2 && end.dests.every(Boolean), 'end card: Ride again and both destinations are on screen');
check(end.subShown, `end card shows its closing line: ${end.sub}`);
await shot(page, 'end');
await page.click('[data-act="replay"]', { timeout: CLICK_MS }).catch((e) => console.log('replay click failed', e.message.slice(0, 200)));
await page.waitForTimeout(800);
const s2 = await st();
check(s2.state === 'riding', 'ride again');
console.log('after replay', s2, 'time', await page.evaluate(() => __bl.info?.().time));

// ---- change destination: the page reloads on the other ride, and its loading screen names it at once
if (!args.noswitch) {
  await page.evaluate(() => __bl.ctx.app.seek(64));
  await page.waitForFunction(() => __bl.ctx.app.state === 'ended', null, { timeout: 120000 }).catch(() => {});
  await page.waitForTimeout(1800);
  // slow every script of the next page down a little so that its loading screen can be looked at
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => console.log('no navigation', e.message.slice(0, 120))),
    page.click(`.bl-end [data-dest="${other}"]`, { timeout: CLICK_MS }).catch((e) => console.log('destination click failed', e.message.slice(0, 200))),
  ]);
  const lo = await loaderText();
  console.log('after choosing', other, JSON.stringify(lo), page.url().replace(/^https?:\/\/[^/]+/, ''));
  check(lo.route === other && lo.kicker.length === 1, `reloaded on ${other}: loading screen says ${lo.kicker[0]}`);
  check(!/[?&]route=/.test(page.url()), 'the ?route= parameter was dropped (the stored choice decides)');
  await shot(page, 'loading', `${route}_to_${other}`);
  await page.waitForFunction(() => window.__bl?.ready, null, { timeout: 240000 });
  await titleReady();
  const t2 = await page.evaluate(() => ({ id: __bl.ctx.routeId, kicker: document.querySelector('.bl-title .bl-kicker').textContent.replace(/\s+/g, ' ').trim(), docTitle: document.title }));
  console.log('title after the switch', JSON.stringify(t2));
  check(t2.id === other, `the ${other} ride is loaded`);
  await shot(page, 'title', `${route}_to_${other}`);
}

console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'no console problems');
console.log(failures ? `${failures} CHECK(S) FAILED` : 'all checks passed');
await browser.close(); server.close();
process.exit(failures ? 1 : 0);
