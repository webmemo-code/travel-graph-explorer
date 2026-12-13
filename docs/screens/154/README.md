# Camera captures for #154

`before-*` is main before #154: one satellite per bot and country, hovering over
the country the request came from. `after-*` is this branch: one satellite per bot,
over its operator's headquarters (`agentSpot` in `src/data/live.ts`). Both sets were
taken by the same script, [`capture.mjs`](capture.mjs), in one run. The full reports
for every case and view are in `before-report.txt` and `after-report.txt`. Only the
frames that show something are kept here.

## Setup

| | |
|---|---|
| URL | `http://localhost:<port>/?live=demo-shots` (`pnpm dev`) |
| Before | a worktree of main with this branch's `src/data/live.ts` copied in, for the two new demo rows |
| Browser | headless Chrome over the DevTools protocol, software WebGL (SwiftShader) |
| Desktop | 1600 × 1000, device pixel ratio 1 |
| Narrow | 390 × 844, DPR 2, mobile and touch emulation |

These are not the #135 settings: desktop there was DPR 1.9 in a real window, so
the images differ in sharpness, and in framing by a few units.

`node capture.mjs <baseUrl> <outDir> <tag> [debugPort]` (set `CHROME` to the
browser's path if it is not the default Windows one). For every case it loads the
page, waits for the scene and the agent rows, turns **Follow** off, presses
**Reset view**, clicks the row, waits 7 s (places 14 s), then saves the frame and
`__scene.shotReport()` with the eye's distance from the centre (`eyeR`). Headless
Chrome only draws frames while it is asked for something, so the script polls
every 250 ms during each wait.

Two rows were added to `DEMO_SHOTS` for this PR: Claude-SearchBot on the
Sossusvlei OKF article, and Amazonbot on Namibia. The panel lists five rows
(`AGENT_ROWS`), so the sixth, Namibia, is selected through `__scene.select` with
the same pair a click would pass.

## Results

| Case | Desktop before → after | Narrow before → after |
|---|---|---|
| 1 Architecture | inside → inside | inside, topic label cut → inside, all labels whole |
| 2 Aman | inside → inside | inside, GPTBot caption cut → inside, whole |
| 3 New Zealand | inside → inside | inside, badge cut at the right edge → inside, whole (eye 49.6, was 40.7) |
| 4 Wilderness | inside → inside | inside → inside |
| 5 Sossusvlei (OKF) | outside → outside | outside → outside |
| 6 Namibia (stand-in) | inside, stand-in shown → same | inside, stand-in shown → same |

No shot that went inside before falls back outside now. Article fetches (case 5)
have no interior shot in either version: the camera frames the article from
outside. On desktop, ClaudeBot's caption in case 1 is cut in both versions.

`*-outside.jpg` is the outside leg of a place, taken 3.2 s after the click, before
the dive: `after-desktop-3-place-outside.jpg` and `after-desktop-6-standin-outside.jpg`
(the Namibia stand-in, with Amazonbot at Seattle next to the Bay Area group).

## Known gaps

- Narrow case 3: the Bay Area satellites (Anthropic, OpenAI, Perplexity) sit close
  together, and their captions overlap each other and a sector label. No caption is
  cut at the frame edge.
- Before and after were taken on one machine with software rendering; frame timing
  can shift a flight by a fraction of a second between runs.
