// Camera captures for #154: each ?live=demo-shots row from home, desktop and narrow.
// Usage: node capture.mjs <baseUrl> <outDir> <tag> [port]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base, outDir, tag, portArg = '9334'] = process.argv.slice(2);
const port = Number(portArg);
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CASES = [
  ['1-topic', /Architecture/],
  ['2-interior', /Aman/],
  ['3-place', /New Zealand/],
  ['4-fallback', /Wilderness/],
  ['5-okf-article', /Sossusvlei|Deadvlei/i],
  ['6-standin', /Namibia/],
];
const VIEWS = {
  desktop: { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false },
  narrow: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
};

const chrome = spawn(process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${outDir}/../prof-${tag}-${Date.now()}`,
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--window-size=1600,1000', '--hide-scrollbars', 'about:blank',
]);
let target;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(250);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
// Headless Chrome only advances animation frames while something asks: poll during every wait.
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await sleep(250); await ev('0'); } };
const clickText = (re) => ev(`(() => { const el = [...document.querySelectorAll('button')].find((b) => ${re}.test(b.innerText || '') || ${re}.test(b.getAttribute('aria-label') || '')); if (!el) return 'missing'; el.click(); return 'ok'; })()`);

await send('Page.enable');
const results = [];
for (const [view, metrics] of Object.entries(VIEWS)) {
  await send('Emulation.setDeviceMetricsOverride', metrics);
  await send('Emulation.setTouchEmulationEnabled', { enabled: metrics.mobile });
  for (const [name, re] of CASES) {
    await send('Page.navigate', { url: `${base}?live=demo-shots` });
    // Loaded: the scene exists and the panel lists the demo rows.
    for (let i = 0; i < 80 && (await ev(`!!(window.__scene && document.querySelectorAll('.agents li button').length >= 5)`)) !== true; i++) await wait(250);
    await wait(3000);
    const follow = await clickText(/Camera follows/);
    await wait(300);
    const reset = await clickText(/^Reset view$/);
    await wait(2500);
    // The panel lists AGENT_ROWS (5); the sixth demo row is selected through the scene, as its click would.
    const row = name === '6-standin'
      ? await ev(`(__scene.select('places/namibia', true, { pair: 'b:travelmemo:amazonbot:ontology:places/namibia' }), 'scene select')`)
      : await ev(`(() => { const el = [...document.querySelectorAll('.agents li button')].find((b) => ${re}.test(b.innerText)); if (!el) return 'missing'; el.click(); return el.innerText.replace(/\\s+/g, ' '); })()`);
    // Places land outside first (border flash, stand-in if any), then dive: note whether a stand-in ever
    // showed, and keep a frame from the outside leg.
    let proxyEver = false;
    const t0 = Date.now();
    let mid = false;
    while (Date.now() - t0 < (/place|standin/.test(name) ? 14000 : 7000)) {
      await sleep(250);
      if ((await ev('__scene.live.proxyShown')) === true) proxyEver = true;
      if (!mid && /place|standin/.test(name) && Date.now() - t0 > 3200) {
        mid = true;
        const m = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
        writeFileSync(`${outDir}/${tag}-${view}-${name}-outside.jpg`, Buffer.from(m.result.data, 'base64'));
      }
    }
    const report = await ev(`JSON.stringify({ ...__scene.shotReport(), eyeR: +__scene.camera.position.length().toFixed(1), proxyEver: ${proxyEver} })`);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    writeFileSync(`${outDir}/${tag}-${view}-${name}.jpg`, Buffer.from(shot.result.data, 'base64'));
    const line = `${tag} ${view} ${name} | follow:${follow} reset:${reset} row:${row} | ${report}`;
    console.log(line);
    results.push(line);
  }
}
writeFileSync(`${outDir}/${tag}-report.txt`, results.join('\n') + '\n');
ws.close();
chrome.kill();
process.exit(0);
