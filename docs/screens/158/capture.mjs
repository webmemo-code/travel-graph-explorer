// Camera captures for #158 (from #154's script): each ?live=demo-shots row from home, desktop and narrow.
// Case 7 twice: selected through the scene (geometry baseline) and clicked in the agents list (Codex on #158).
// Case 6 three times: scene select, a real tap, and Camera follows picking the row up as a new fetch; its
// stand-in is sampled every ~100 ms through the outside pause and the fade-out (#158).
// Usage: node capture.mjs <baseUrl> <outDir> <tag> [port]   (CHROME=<path> for another browser)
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
  ['6-standin-click', /Namibia/],
  ['6-standin-follow', /Namibia/],
  ['7-okf-fits', /San Francisco/],
  ['7-okf-click', /San Francisco/],
];
// Brought into the list by keeping only its row in the panel's feed (?debug), so a real click opens the details sheet.
// ONLY=<name,name> runs just those cases, e.g. to retake one.
const ONLY = process.env.ONLY?.split(',');
const LIST_ONLY = { '7-okf-click': 'chatgpt-user', '6-standin-click': 'amazonbot' };
// Left to Camera follows: the row is taken out of the feed and put back, so it arrives as a new fetch.
const FOLLOW = { '6-standin-follow': 'amazonbot' };
// Rows past the panel's five (AGENT_ROWS) are selected through the scene, as their click would.
const SCENE_ROWS = {
  '6-standin': ['places/namibia', 'b:travelmemo:amazonbot:ontology:places/namibia'],
  '7-okf-fits': ['post:travelmemo:4448', 'b:travelmemo:chatgpt-user:okf:4448'],
};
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
let timeouts = 0;
// A reply headless Chrome drops would hang the run for good: give up on it after 30 s and carry on.
const send = (method, params = {}) => new Promise((r) => {
  const i = ++id;
  const t = setTimeout(() => { pending.delete(i); timeouts++; console.error(`no reply to ${method} after 30 s`); r({}); }, 30000);
  pending.set(i, (m) => { clearTimeout(t); r(m); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
// Headless Chrome only advances animation frames while something asks: poll during every wait.
const wait = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { await sleep(250); await ev('0'); } };
const clickText = (re) => ev(`(() => { const el = [...document.querySelectorAll('button')].find((b) => ${re}.test(b.innerText || '') || ${re}.test(b.getAttribute('aria-label') || '')); if (!el) return 'missing'; el.click(); return 'ok'; })()`);

await send('Page.enable');
const results = [];
// VIEW=desktop or VIEW=narrow runs just that screen.
for (const [view, metrics] of Object.entries(VIEWS).filter(([v]) => !process.env.VIEW || process.env.VIEW === v)) {
  await send('Emulation.setDeviceMetricsOverride', metrics);
  await send('Emulation.setTouchEmulationEnabled', { enabled: metrics.mobile });
  for (const [name, re] of CASES.filter(([n]) => !ONLY || ONLY.includes(n))) {
    await send('Page.navigate', { url: `${base}?live=demo-shots&debug` });
    // Loaded: the scene exists and the panel lists the demo rows.
    for (let i = 0; i < 80 && (await ev(`!!(window.__scene && document.querySelectorAll('.agents li button').length >= 5)`)) !== true; i++) await wait(250);
    await wait(3000);
    const follow = FOLLOW[name] ? 'left on' : await clickText(/Camera follows/);
    await wait(300);
    const reset = await clickText(/^Reset view$/);
    await wait(2500);
    // Places land outside, pause DIVE_PAUSE_MS (1 s) while the border flashes, then dive. Headless Chrome can
    // stall longer than that between polls, so the page holds that one timer until the outside frame is
    // taken (Codex on #157); every other timer runs as usual.
    const place = /place|standin/.test(name);
    if (place) await ev(`(() => { const st = window.setTimeout; window.__held = null; window.setTimeout = (fn, ms, ...a) => {
      if (ms !== 1000 || window.__held) return st(fn, ms, ...a);
      window.__held = fn; window.setTimeout = st; return 0; }; })()`);
    // A demo poll (every 20 s) restores the full list: keep the row and tap it in one go, retrying if a poll
    // landed in between, so the tap never misses ('missing' would leave the home view).
    const listOnly = LIST_ONLY[name]
      ? await ev(`(async () => { for (let i = 0; i < 5; i++) {
          setLiveState((d) => ({ ...d, travelmemo: { ...d.travelmemo, bots: d.travelmemo.bots.filter((b) => b.bot === ${JSON.stringify(LIST_ONLY[name])}) } }));
          await new Promise((r) => setTimeout(r, 300));
          const el = [...document.querySelectorAll('.agents li button')].find((b) => ${re}.test(b.innerText));
          if (el) { el.click(); return el.innerText.replace(/\\s+/g, ' '); }
        } return 'missing'; })()`)
      : null;
    const followed = FOLLOW[name]
      ? await ev(`(async () => { let full = null;
          setLiveState((d) => { full = d; return { ...d, travelmemo: { ...d.travelmemo, bots: d.travelmemo.bots.filter((b) => b.bot !== ${JSON.stringify(FOLLOW[name])}) } }; });
          await new Promise((r) => setTimeout(r, 400));
          setLiveState({ ...full, travelmemo: { ...full.travelmemo } });
          return 'follow: new ' + ${JSON.stringify(FOLLOW[name])}; })()`)
      : null;
    const row = followed ?? listOnly ?? (SCENE_ROWS[name]
      ? await ev(`(__scene.select(${JSON.stringify(SCENE_ROWS[name][0])}, true, { pair: ${JSON.stringify(SCENE_ROWS[name][1])} }), 'scene select')`)
      : await ev(`(() => { const el = [...document.querySelectorAll('.agents li button')].find((b) => ${re}.test(b.innerText)); if (!el) return 'missing'; el.click(); return el.innerText.replace(/\\s+/g, ' '); })()`));
    const measure = (extra) => ev(`JSON.stringify({ ...__scene.shotReport(), eyeR: +__scene.camera.position.length().toFixed(1)${extra} })`);
    let proxyEver = false;
    let outside = null;
    const t0 = Date.now();
    let end = FOLLOW[name] ? 45000 : place ? 14000 : 7000;
    // The stand-in, sampled through the outside pause and its fade-out (#158).
    const st = { pause: 0, pauseBad: 0, fade: 0, fadeBad: 0, switches: 0, slots: [], badges: 0 };
    let lastSlot;
    const timeouts0 = timeouts;
    const sample = async (phase) => {
      const r = JSON.parse(await ev('JSON.stringify(__scene.shotReport().standIn ?? null)'));
      if (!r) return false;
      const why = [!r.label && 'label', r.label && !r.labelClear && 'overlap', !r.captionClear && 'caption', phase === 'pause' && !r.badgeInFrame && 'badge'].filter(Boolean);
      const bad = why.length > 0;
      for (const k of why) st[k] = (st[k] ?? 0) + 1;
      st[phase]++;
      if (bad) st[phase + 'Bad']++;
      // The first bad sample, with the boxes compared and the camera's pose: badge clash or caption clash (Codex on #165).
      if (bad && !st.firstBad) st.firstBad = { phase, why, rects: r.rects, cam: JSON.parse(await ev(`JSON.stringify({ p: __scene.camera.position.toArray().map((v) => +v.toFixed(2)), q: __scene.camera.quaternion.toArray().map((v) => +v.toFixed(3)) })`)) };
      if (!r.badgeInFrame) st.badges++;
      if (lastSlot !== undefined && r.slot !== lastSlot) st.switches++;
      if (!st.slots.includes(r.slot)) st.slots.push(r.slot);
      lastSlot = r.slot;
      return true;
    };
    let released = false;
    while (Date.now() - t0 < end) {
      await sleep(100);
      if ((await ev('__scene.live.proxyShown')) === true) proxyEver = true;
      if (released) await sample('fade');
      if (place && !outside && (await ev('!!window.__held')) === true) {
        // Landed outside: let the border flash and the stand-in fade in for the pause's length, sampling, then release the dive.
        const p0 = Date.now();
        while (Date.now() - p0 < 1000) { await sleep(100); await sample('pause'); }
        const m = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
        outside = await measure(`, at: ${Date.now() - t0}`);
        writeFileSync(`${outDir}/${tag}-${view}-${name}-outside.jpg`, Buffer.from(m.result.data, 'base64'));
        await ev('(window.__held(), 1)');
        released = true;
        end = Date.now() - t0 + 8000; // the dive, however long the outside leg took
      }
    }
    const report = await measure(`, proxyEver: ${proxyEver}`);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
    writeFileSync(`${outDir}/${tag}-${view}-${name}.jpg`, Buffer.from(shot.result.data, 'base64'));
    const sheet = await ev(`!!document.querySelector('.app > .details')`);
    const stand = /standin/.test(name) ? ` | standIn ${JSON.stringify(st)}` : '';
    // Missing evidence is not a pass: a place that never held outside, a stand-in never sampled there, a dropped reply.
    const missing = [place && !outside && 'no hold', /standin/.test(name) && st.pause === 0 && 'no pause samples', timeouts > timeouts0 && `${timeouts - timeouts0} DevTools timeouts`].filter(Boolean);
    const incomplete = missing.length ? ` | INCOMPLETE: ${missing.join(', ')}` : '';
    const line = `${tag} ${view} ${name} | follow:${follow} reset:${reset} row:${row} sheet:${sheet} | ${report}${outside ? ` | outside ${outside}` : ''}${stand}${incomplete}`;
    console.log(line);
    results.push(line);
  }
}
writeFileSync(`${outDir}/${tag}-report.txt`, results.join('\n') + '\n');
ws.close();
chrome.kill();
process.exit(0);
