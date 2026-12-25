// Headless screenshot harness.
//
//   node tools/shot.mjs --out shots/a.png --t 12 --cam drone
//   node tools/shot.mjs --out shots/b.png --t 30 --campos=-120,8,380 --look=-60,6,400 --fov 40 --modules sky,terrain,ocean
//   node tools/shot.mjs --out shots/c.png --t 5 --q medium --size 1280x720 --modules sky,train --skip post
//   node tools/shot.mjs --seq 0,10,20,30 --cam cinematic --out shots/seq.png      (writes seq_0.png, seq_10.png ...)
//
// Options: --t <rideTime>  --cam <mode>  --campos x,y,z  --look x,y,z  --fov deg  --modules a,b  --skip a,b
//          --route coast|leman (which ride; default coast)
//          --q low|medium|high|ultra  --size WxH (default 960x540)  --nopost  --ui (keep UI visible, no still mode)
//          --wait ms (extra wait, default 0)  --live seconds (run the real loop with autostart and capture at the end)
//          --start T (with --live: start the ride clock at T, e.g. --live 6 --start 58 to see the arrival and end card)
// Prints console errors/warnings from the page and renderer statistics (draw calls, triangles).
// Runs on software WebGL, so a frame can take several seconds: be patient, keep sizes modest.
import { createRequire } from 'node:module';
import path from 'node:path';
import { mkdirSync, existsSync, writeFileSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readFile } from 'node:fs/promises';
import { startServer, ROOT } from './serve.mjs';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require('/opt/node22/lib/node_modules/playwright')); }

const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  let a = argv[i];
  if (!a.startsWith('--')) continue;
  a = a.slice(2);
  if (a.includes('=')) { const [k, ...v] = a.split('='); args[k] = v.join('='); }
  else if (i + 1 < argv.length && !/^--[a-z]/i.test(argv[i + 1])) args[a] = argv[++i];
  else args[a] = true;
}
const [W, H] = String(args.size || '960x540').split('x').map(Number);
const out = path.resolve(ROOT, args.out || 'shots/shot.png');
mkdirSync(path.dirname(out), { recursive: true });

// At most MAX_PARALLEL renders at once on the machine (software WebGL uses every core): wait for a free slot.
const MAX_PARALLEL = 3, LOCK_DIR = path.join(tmpdir(), 'bl-shot-locks');
mkdirSync(LOCK_DIR, { recursive: true });
let slot = null;
for (const t0 = Date.now(); !slot;) {
  for (let i = 0; i < MAX_PARALLEL && !slot; i++) {
    const f = path.join(LOCK_DIR, `slot${i}`);
    try { writeFileSync(f, String(process.pid), { flag: 'wx' }); slot = f; } catch {
      try {
        const pid = Number(readFileSync(f, 'utf8'));
        let alive = true; try { process.kill(pid, 0); } catch { alive = false; }
        if (!alive || Date.now() - statSync(f).mtimeMs > 15 * 60 * 1000) rmSync(f, { force: true });
      } catch { /* raced with another process */ }
    }
  }
  if (!slot) { if (Date.now() - t0 > 30 * 60 * 1000) { console.log('[shot] no free render slot after 30 min'); process.exit(1); } await new Promise((r) => setTimeout(r, 700 + Math.random() * 600)); }
}
const release = () => { if (slot) { rmSync(slot, { force: true }); slot = null; } };
process.on('exit', release);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { release(); process.exit(1); });

const { server, port } = await startServer(0);
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });

// Serve the CDN import-map targets from node_modules (the sandbox has no CDN access).
await page.route('https://cdn.jsdelivr.net/npm/three@*/**', async (route) => {
  const rel = new URL(route.request().url()).pathname.replace(/^\/npm\/three@[^/]+\//, '');
  const file = path.join(ROOT, 'node_modules/three', rel);
  if (!existsSync(file)) return route.fulfill({ status: 404, body: 'missing ' + rel });
  route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: await readFile(file) });
});
await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
await page.route(/youtube(-nocookie)?\.com/, (route) => route.abort()); // the built-in music takes over

let problems = 0;
page.on('console', (m) => {
  const type = m.type();
  if (/GPU stall due to ReadPixels/.test(m.text())) return;
  if (type === 'error' || type === 'warning') { problems++; console.log(`[page ${type}] ${m.text().slice(0, 1800)}`); }
  else if (args.verbose) console.log(`[page ${type}] ${m.text().slice(0, 600)}`);
});
page.on('pageerror', (e) => { problems++; console.log(`[page exception] ${e.message}\n${(e.stack || '').split('\n').slice(0, 6).join('\n')}`); });
page.on('requestfailed', (r) => { if (!/fonts\./.test(r.url())) console.log(`[request failed] ${r.url()} ${r.failure()?.errorText}`); });

const q = new URLSearchParams();
const times = args.seq ? String(args.seq).split(',').map(Number) : [args.t !== undefined ? Number(args.t) : 0];
const live = args.live !== undefined;
if (!live && !args.ui) q.set('t', String(times[0]));
if (live) { q.set('autostart', '1'); if (args.start !== undefined) q.set('start', String(args.start)); }
for (const k of ['cam', 'campos', 'look', 'fov', 'modules', 'skip', 'q', 'route']) if (args[k] !== undefined && args[k] !== true) q.set(k, String(args[k]));
if (args.nopost) q.set('nopost', '1');
if (!q.has('q')) q.set('q', 'medium');

const url = `http://127.0.0.1:${port}/index.html?${q}`;
const t0 = Date.now();
await page.goto(url, { waitUntil: 'load' });
try {
  await page.waitForFunction(() => window.__bl && window.__bl.ready, null, { timeout: 240000 });
} catch (e) {
  console.log('[shot] the app did not become ready within 240 s');
}
console.log(`[shot] ready in ${((Date.now() - t0) / 1000).toFixed(1)} s  ${url.replace(`http://127.0.0.1:${port}`, '')}`);

async function snap(file) {
  if (args.wait) await page.waitForTimeout(Number(args.wait));
  await page.screenshot({ path: file });
  console.log(`[shot] wrote ${path.relative(ROOT, file)}`);
}

if (live) {
  await page.waitForTimeout(Number(args.live) * 1000);
  const info = await page.evaluate(() => window.__bl.info());
  console.log('[shot] live info', JSON.stringify(info));
  await snap(out);
} else if (args.ui) {
  await page.waitForTimeout(1500);
  await snap(out);
} else {
  for (const t of times) {
    const t1 = Date.now();
    const info = await page.evaluate(([tt, cam]) => window.__bl.renderAt(tt, cam ? { cam } : {}), [t, args.cam && args.cam !== true ? args.cam : null]);
    await page.waitForTimeout(60);
    console.log(`[shot] t=${t} frame ${((Date.now() - t1) / 1000).toFixed(1)} s  calls=${info.calls} tris=${info.triangles} geoms=${info.geometries} tex=${info.textures} programs=${info.programs}${info.failed.length ? '  FAILED MODULES: ' + info.failed.join(',') : ''}`);
    const file = times.length > 1 ? out.replace(/(\.\w+)$/, `_${t}$1`) : out;
    await snap(file);
  }
}
if (problems) console.log(`[shot] ${problems} console problem(s) reported above`);
await browser.close();
server.close();
