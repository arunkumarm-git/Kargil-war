/* Headless screenshot + performance check for every chapter. No dependencies.
   Usage: node scripts/visual-check.mjs [chapter prefix ...]     e.g. ch02 ch06
   Needs Node 22+ (built-in WebSocket) and Chrome or Edge; set CHROME_PATH to override.
   Writes .cache/visual-check/<chapter>.jpg and results.json. Exits 1 on any script error.
   Chapters run one after another on purpose: sharing the GPU would spoil the timings. */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = join(ROOT, '.cache', 'visual-check');
const SAMPLE_MS = 2500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browserPath = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!browserPath) {
  console.error('Chrome or Edge not found. Set CHROME_PATH.');
  process.exit(1);
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const server = createServer(async (req, res) => {
  const path = resolve(ROOT, `.${decodeURIComponent(new URL(req.url, 'http://x').pathname)}`);
  const file = path === ROOT ? join(ROOT, 'index.html') : path;
  if (!file.startsWith(ROOT + sep)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;

const profile = mkdtempSync(join(tmpdir(), 'kargil-check-'));
const browser = spawn(browserPath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1600,900',
  '--no-first-run', '--mute-audio', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', 'about:blank',
]);
const browserExit = new Promise((r) => browser.once('exit', r));

async function connect() {
  const port = await new Promise((ok, fail) => {
    let log = '';
    browser.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/);
      if (m) ok(m[1]);
    });
    setTimeout(() => fail(new Error('Browser did not start')), 20000).unref();
  });
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  const pending = new Map();
  const errors = [];
  let id = 0;
  ws.onmessage = (msg) => {
    const d = JSON.parse(msg.data);
    if (d.id) {
      pending.get(d.id)(d);
      pending.delete(d.id);
    } else if (d.method === 'Runtime.exceptionThrown') {
      const x = d.params.exceptionDetails;
      errors.push(x.exception?.description || x.text);
    } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
      errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((r) => {
    pending.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || 'evaluate failed');
    return result.result.value;
  };
  return { send, evaluate, errors };
}

/* Runs in the page: samples whole-frame time and per-frame renderer totals. */
const measure = `new Promise((done) => {
  const e = __kargilGame.engine, info = e.renderer.info, render = e.render, times = [];
  let start = performance.now(), last = start, calls = 0, tris = 0;
  info.autoReset = false;
  e.render = function (...a) {
    info.reset();
    render.apply(this, a);
    const now = performance.now();
    times.push(now - last); last = now;
    calls += info.render.calls; tris += info.render.triangles;
    if (now - start < ${SAMPLE_MS}) return;
    delete e.render; info.autoReset = true;
    times.sort((a, b) => a - b);
    const at = (q) => +times[Math.floor((times.length - 1) * q)].toFixed(1);
    done({ ms: at(0.5), p95: at(0.95), calls: Math.round(calls / times.length), tris: Math.round(tris / times.length), frames: times.length });
  };
})`;

let failed = false;
try {
  const { send, evaluate, errors } = await connect();
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url });
  const deadline = Date.now() + 60000;
  while (!(await evaluate('!!window.__kargilGame?.modelsReady'))) {
    if (Date.now() > deadline) throw new Error(`Game did not load. ${errors.join('\n')}`);
    await sleep(250);
  }

  const wanted = process.argv.slice(2);
  const all = await evaluate(`import('/src/chapters/registry.js').then((m) => m.CHAPTER_REGISTRY.filter((c) => c.playable).map((c) => c.id))`);
  const chapters = all.filter((c) => !wanted.length || wanted.some((w) => c.startsWith(w)));
  if (!chapters.length) throw new Error(`No chapter matches. Available: ${all.join(', ')}`);

  mkdirSync(OUT, { recursive: true });
  const resultsFile = join(OUT, 'results.json');
  const results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, 'utf8')) : {};
  // Fixed resolution, so numbers compare across runs
  await evaluate(`(() => { const e = __kargilGame.engine; e.applyQuality('high'); e.drsEnabled = false; e.renderer.setPixelRatio(1); e.resize(); })()`);
  console.log('chapter                  median ms  p95 ms  draw calls  triangles  (previous ms / calls)');

  for (const id of chapters) {
    const before = errors.length;
    await evaluate(`__kargilGame.startChapter('${id}')`);
    if ((await evaluate('__kargilGame.activeMeta?.id')) !== id) errors.push(`${id} failed to start`);
    await evaluate('for (let i = 0; i < 30 && __kargilGame.cutscene.active; i++) __kargilGame.cutscene.skip()');
    await evaluate('__kargilGame.player.damage = () => {}'); // Stay alive while sampling
    await sleep(1200); // Let shaders compile and the camera settle
    const r = await evaluate(measure);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
    writeFileSync(join(OUT, `${id}.jpg`), Buffer.from(shot.result.data, 'base64'));
    const old = results[id];
    results[id] = r;
    console.log(`${id.padEnd(24)} ${String(r.ms).padStart(9)} ${String(r.p95).padStart(7)} ${String(r.calls).padStart(11)} ${String(r.tris).padStart(10)}  ${old ? `(${old.ms} / ${old.calls})` : ''}`);
    for (const e of errors.slice(before)) console.log(`  ERROR ${e.slice(0, 400)}`);
  }
  writeFileSync(resultsFile, JSON.stringify(results, null, 2));
  failed = errors.length > 0;
  console.log(`${failed ? `${errors.length} error(s).` : 'No script errors.'} Screenshots: ${OUT}`);
} catch (err) {
  failed = true;
  console.error(err.message);
} finally {
  browser.kill();
  await browserExit;
  server.close();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    /* Browser still releasing its temporary profile; the OS will clean it up */
  }
}
process.exit(failed ? 1 : 0);
