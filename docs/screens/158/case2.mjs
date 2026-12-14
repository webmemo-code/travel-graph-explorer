// Case 2 of #158 (GPTBot → Aman, seen from inside): the same shot whatever the moment of the tap
// and whenever the HUD settles. Each variant starts from a fresh load and reset view, lands, then
// samples shotReport() every 100 ms for 1 s: the rendered Aman label, the agent's caption and the
// whole badge in the free area (under the readers bar, above the sheet or Lens), and the pose.
// Usage: node case2.mjs <baseUrl> <outDir> <tag> [port] [variant,variant]   (CHROME=<path> for another browser)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base, outDir, tag, portArg = '9420', only] = process.argv.slice(2);
const port = Number(portArg);
mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROW = 'b:travelmemo:gptbot:ontology:organizations/aman';
const VIEWS = {
  desktop: { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false },
  narrow: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
};
// tap-*: a real tap on the row, timed to the top or bottom of the satellite's hover (Codex on #158).
// sheet-*: a scene select with the final sheet inset forced before the flight, during it, or just after
// landing, also under reduced motion. lens-*: a synthetic pop-up edge (`setCover`) inside the free area that
// clips the first shot, before the tap or mid-flight; tall: none fits, before the tap, mid-flight or after landing
// (Codex on #166). swiss: the real Swiss Lens (?live=demo-swiss, whose feed has no agent rows) reports its top
// edge to the scene while open and null once closed; the interior fit under an edge is the lens-* variants.
const VARIANTS = [
  ['desktop', 'tap-top'], ['desktop', 'tap-bottom'],
  ['narrow', 'tap-top'], ['narrow', 'tap-bottom'],
  ['narrow', 'sheet-pre'], ['narrow', 'sheet-mid'], ['narrow', 'sheet-late'], ['narrow', 'sheet-late-reduced'],
  ['narrow', 'lens'], ['narrow', 'lens-mid'], ['narrow', 'lens-tall'], ['narrow', 'lens-tall-mid'], ['narrow', 'lens-tall-late'],
  ['desktop', 'swiss'],
].filter(([, v]) => !only || only.split(',').includes(v));
// The sheet's bottom inset on a phone once it is open (from the real-tap captures).
const SHEET_BOTTOM = 396;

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
let timeouts = 0;
const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => {
  const i = ++id;
  const t = setTimeout(() => { pending.delete(i); timeouts++; r({}); }, 30000);
  pending.set(i, (m) => { clearTimeout(t); r(m); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await sleep(100); await ev('0'); } };
const clickText = (re) => ev(`(() => { const el = [...document.querySelectorAll('button')].find((b) => ${re}.test(b.innerText || '') || ${re}.test(b.getAttribute('aria-label') || '')); if (!el) return 'missing'; el.click(); return 'ok'; })()`);
// The final insets: now's, with the sheet's bottom.
const forceSheet = `(() => { const n = __scene.shotReport().geom.now; __scene.setSafeArea({ top: n.top, right: n.right, bottom: ${SHEET_BOTTOM}, left: n.left }); return 'sheet'; })()`;
// Wait in the page until the caption rides at the top (+1) or bottom (-1) of its hover, then tap the row there.
const tapAt = (sign) => `(async () => {
  const fixed = () => __scene.live.pathOf('${ROW}').points[0].y * 1.06;
  for (let i = 0; i < 400; i++) {
    const y = __scene.labels.box(__scene.live.pathOf('${ROW}').sat)?.at.y;
    const k = y === undefined ? 0 : (y / fixed() - 1) / 0.012;
    if (${sign} * k > 0.8) {
      const el = [...document.querySelectorAll('.agents li button')].find((b) => /Aman/.test(b.innerText));
      if (!el) return 'missing';
      el.click();
      return 'tap at hover ' + k.toFixed(2);
    }
    await new Promise((r) => setTimeout(r, 16));
  }
  return 'no phase';
})()`;

const lines = [];
for (const [view, variant] of VARIANTS) {
  const t0 = timeouts;
  await send('Emulation.setDeviceMetricsOverride', VIEWS[view]);
  await send('Emulation.setTouchEmulationEnabled', { enabled: VIEWS[view].mobile });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: /reduced/.test(variant) ? 'reduce' : 'no-preference' }] });
  const swiss = variant === 'swiss';
  await send('Page.navigate', { url: `${base}?live=${swiss ? 'demo-swiss' : 'demo-shots'}&debug` });
  for (let i = 0; i < 80 && (await ev(swiss ? `!!(window.__scene && document.querySelectorAll('.agents li button').length >= 1)` : `!!(window.__scene && __scene.live.pathOf('${ROW}') && document.querySelectorAll('.agents li button').length >= 5)`)) !== true; i++) await wait(250);
  await wait(3000);
  const follow = await clickText(/Camera follows/);
  await wait(300);
  await clickText(/^Reset view$/);
  await wait(2500);
  const h = VIEWS[view].height;
  let act = '';
  // An edge inside the free area that clips the first shot on a phone (top 142, sheet bottom 396): -0.4 of its half-height.
  const clip = Math.round(142 + ((1 - -0.45) * (h - 142 - SHEET_BOTTOM)) / 2);
  const tall = Math.round(h * 0.3);
  if (variant === 'lens') act = await ev(`(__scene.setCover(${clip}), 'lens at ${clip}')`);
  if (variant === 'lens-tall') act = await ev(`(__scene.setCover(${tall}), 'tall lens')`);
  if (swiss) { for (let i = 0; i < 40 && (await ev(`!!document.querySelector('[aria-label="Swiss lens"].swiss-lens')`)) !== true; i++) await wait(250); act = (await ev(`!!document.querySelector('.swiss-lens')`)) ? 'swiss lens open' : 'swiss lens missing'; }
  if (variant === 'sheet-pre') act = await ev(forceSheet);
  const sel = `(__scene.select('organizations/aman', true, { pair: '${ROW}' }), 'scene select')`;
  if (swiss) {
    const open = await ev(`JSON.stringify({ panel: Math.round(document.querySelector('.swiss-lens').getBoundingClientRect().top), scene: __scene.shotReport().geom.now.cover })`);
    await ev(`document.querySelector('.swiss-lens button[aria-label^="Close"]')?.click()`);
    await wait(1500);
    const closed = await ev(`JSON.stringify({ panel: !!document.querySelector('.swiss-lens'), scene: __scene.shotReport().geom.now.cover })`);
    const line = `${tag} ${view} ${variant} | ${act} | open ${open} | closed ${closed}`;
    console.log(line);
    lines.push(line);
    continue;
  }
  const row = variant.startsWith('sheet') ? await ev(sel) : await ev(tapAt(variant === 'tap-bottom' ? -1 : 1));
  if (variant === 'sheet-mid') { await wait(600); act = await ev(forceSheet); }
  if (variant === 'lens-mid') { await wait(600); act = await ev(`(__scene.setCover(${clip}), 'lens at ${clip} mid-flight')`); }
  if (variant === 'lens-tall-mid') { await wait(600); act = await ev(`(__scene.setCover(${tall}), 'tall lens mid-flight')`); }
  // Landed: no flight left (or give up after 8 s).
  for (let i = 0; i < 80 && (await ev('!!__scene.flight')) === true; i++) await sleep(100);
  if (/sheet-late/.test(variant)) act = await ev(forceSheet);
  if (variant === 'lens-tall-late') act = await ev(`(__scene.setCover(${tall}), 'tall lens after landing')`);
  if (/mid|late/.test(variant)) for (let i = 0; i < 80 && (await ev('!!__scene.flight')) === true; i++) await sleep(100);
  await wait(1200);
  const samples = [];
  for (let i = 0; i < 10; i++) {
    await sleep(100);
    samples.push(JSON.parse(await ev(`JSON.stringify((() => { const r = __scene.shotReport(); const c = __scene.camera.position, t = __scene.controls.target;
      return { interior: r.interior, label: r.label, caption: r.agentLabel, sat: r.satInFrame, badge: r.pair?.badgeInFrame ?? null, fit: r.interiorFit, refit: r.refit,
        pose: [c.x, c.y, c.z, t.x, t.y, t.z].map((v) => +v.toFixed(2)), bottom: r.geom.now.bottom, cover: r.geom.now.cover,
        drawn: !!__scene.live.satCorners(__scene.live.pathOf('${ROW}')?.sat), capRect: __scene.labels.placed(__scene.live.pathOf('${ROW}')?.sat) }; })())`)));
  }
  if (process.env.DEBUG) console.log(JSON.stringify(samples.map((s) => [s.caption, s.badge, s.drawn, s.capRect && s.capRect.map(Math.round)])));
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  writeFileSync(`${outDir}/${tag}-${view}-${variant}.jpg`, Buffer.from(shot.result?.data ?? '', 'base64'));
  const last = samples[samples.length - 1];
  const count = (k) => samples.filter((s) => s[k] === true).length;
  // Still: no coordinate moves more than 0.05 over the second (the controls' damping settles in hundredths).
  const steady = samples.every((s) => s.pose.every((v, i) => Math.abs(v - last.pose[i]) <= 0.05));
  const hidden = samples.filter((s) => !s.drawn).length;
  const missing = [!/^(tap|scene)/.test(row) && `row ${row}`, timeouts > t0 && `${timeouts - t0} DevTools timeouts`].filter(Boolean);
  const line = `${tag} ${view} ${variant} | follow:${follow} row:${row}${act ? ` act:${act}` : ''} | interior:${last.interior} fit:${last.fit} refit:${last.refit} label ${count('label')}/10 caption ${count('caption')}/10 sat ${count('sat')}/10 badge ${count('badge')}/10 steady:${steady}${hidden ? ` satellite not drawn ${hidden}/10` : ''} | bottom ${last.bottom} cover ${last.cover} | pose ${JSON.stringify(last.pose)}${missing.length ? ` | INCOMPLETE: ${missing.join(', ')}` : ''}`;
  console.log(line);
  lines.push(line);
}
writeFileSync(`${outDir}/${tag}-case2-report.txt`, lines.join('\n') + '\n');
ws.close();
chrome.kill();
process.exit(0);
